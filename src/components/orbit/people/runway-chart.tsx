import type { RunwayChart } from "@/lib/orbit/people/research";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * The funding runway as a chart (owner's request, 2026-12-25): one bar for
 * each NIH award still running, stopping on the day the project ends. An
 * award that ends within a year is gold; the others are blue. A shared
 * program (a center, a training program) is a fainter bar and says so, since
 * the runway's number leaves it out. Two lines run
 * down the chart: today, and the next day NIH takes new R01 applications.
 *
 * The chart is a picture of what each row already says in words: the title,
 * the award's number and the person's part in it, and the end date. So the
 * bars and lines are hidden from a screen reader, which reads the rows.
 *
 * `runwayChart` (lib/orbit/people/research.ts) works out every position;
 * this only draws them. The plot stops `LABEL` pixels short of the right
 * edge, so the date after the longest bar has room.
 */
const LABEL = 132;
/** The award beside its bar above 900 pixels, and over it below. */
const ROW = "grid min-[901px]:grid-cols-[minmax(0,340px)_minmax(0,1fr)] min-[901px]:gap-x-6";
const pct = (x: number): string => `${(x * 100).toFixed(3)}%`;

/** The two lines, drawn in every row so they run the height of the chart. */
function Lines({ chart }: { chart: RunwayChart }) {
  return (
    <>
      <span data-line="today" className="absolute -top-px bottom-0 w-px bg-orbit-ink/80" style={{ left: pct(chart.today.x) }} />
      <span data-line="next" className="absolute -top-px bottom-0 w-0 border-l border-dashed border-orbit-gold" style={{ left: pct(chart.next.x) }} />
    </>
  );
}

export function RunwayChartView({ chart }: { chart: RunwayChart }) {
  return (
    <section aria-labelledby="person-runway-chart" data-runway-chart className="flex flex-col">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 pb-3">
        <h3 id="person-runway-chart" className="font-orbit-serif text-[21px] font-[500] leading-[1.3] tracking-[-0.012em] text-orbit-ink">
          Funding runway
        </h3>
        <p className="text-[13px] text-orbit-muted">Active NIH awards, by the day each one ends</p>
      </div>

      {chart.bars.length ? (
        <>
          <div aria-hidden="true" className={cn(ROW, "border-t border-orbit-rule")}>
            <span className="max-[900px]:hidden" />
            <div className="relative h-[30px]">
              <div className="absolute inset-y-0 left-0" style={{ right: LABEL }}>
                {chart.years.map((y) => (
                  <span key={y.year} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 font-orbit-mono text-[11.5px] text-orbit-muted" style={{ left: pct(y.x) }}>
                    {y.year}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <ol className="flex flex-col">
            {chart.bars.map((b) => (
              <li key={b.key} data-bar={b.soon ? "soon" : "later"} className={cn(ROW, "border-t border-orbit-rule")}>
                <div className="flex flex-col gap-1 py-3 max-[900px]:pb-1">
                  <span className="text-[15px] font-semibold leading-[1.35] text-orbit-ink">{b.title}</span>
                  {b.meta ? <span className="font-orbit-mono text-[11.5px] text-orbit-muted">{b.meta}</span> : null}
                </div>
                <div className="relative min-h-[36px]">
                  <div className="absolute inset-y-0 left-0" style={{ right: LABEL }}>
                    <span aria-hidden="true">
                      <Lines chart={chart} />
                      <span className={cn("absolute left-0 top-1/2 h-[7px] -translate-y-1/2", b.shared ? (b.soon ? "bg-orbit-gold/45" : "bg-orbit-blue/30") : b.soon ? "bg-orbit-gold" : "bg-orbit-blue/70")} style={{ width: pct(b.x) }} />
                    </span>
                    <span className={cn("absolute top-1/2 -translate-y-1/2 whitespace-nowrap pl-2 text-[14px]", b.soon ? "font-semibold text-orbit-gold" : "text-orbit-text")} style={{ left: pct(b.labelX) }}>
                      {b.label}
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ol>

          <p className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-orbit-rule pt-3 text-[13px] text-orbit-muted" data-legend>
            <span className="inline-flex items-center gap-2">
              <span aria-hidden="true" className="h-[14px] w-px bg-orbit-ink/80" />
              {chart.today.label}
            </span>
            <span className="inline-flex items-center gap-2">
              <span aria-hidden="true" className="h-[14px] w-0 border-l border-dashed border-orbit-gold" />
              {chart.next.label}
            </span>
            {chart.bars.some((b) => b.soon) ? (
              <span className="inline-flex items-center gap-2">
                <span aria-hidden="true" className="h-[7px] w-[18px] bg-orbit-gold" />
                Ends within a year
              </span>
            ) : null}
            {chart.bars.some((b) => b.shared) ? (
              <span className="inline-flex items-center gap-2">
                <span aria-hidden="true" className="h-[7px] w-[18px] bg-orbit-blue/30" />
                Shared program, not counted in the runway
              </span>
            ) : null}
          </p>
        </>
      ) : (
        <p className="border-t border-orbit-rule pt-3 text-[14px] text-orbit-muted">No NIH award is running with an end date on record.</p>
      )}

      <p className="flex max-w-[76ch] items-center gap-2 pt-3 text-[13px] text-orbit-muted">
        End dates are the ones NIH RePORTER lists.
        <HelpMark about="What is not in the record">A renewal under review, and money from foundations or industry, are not in the record.</HelpMark>
      </p>
    </section>
  );
}
