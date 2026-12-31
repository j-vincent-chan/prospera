import { Fragment, type ReactNode } from "react";
import { td } from "@/components/orbit/opportunity/styles";
import { body, cellLabel, cellLink, columnHead, h2, SupportsLine } from "@/components/orbit/people/profile-parts";
import { EditCell, EditHead, EditUnder, type RowEdit } from "@/components/orbit/people/row-edit";
import type { FundingBar, FundingView } from "@/lib/orbit/people/funding";
import { cn } from "@/lib/utils/cn";

/** The award beside its bar above 900 pixels, and over it below. */
const ROW = "grid min-[901px]:grid-cols-[minmax(0,340px)_minmax(0,1fr)] min-[901px]:gap-x-6";
/** The plot stops short of the right edge, so the last year's label has room. */
const PLOT = "absolute inset-y-0 left-0 right-5";
const pct = (x: number): string => `${(x * 100).toFixed(3)}%`;
/** The time without the grant: gold stripes, from the token, on nothing. */
const HATCH = { background: "repeating-linear-gradient(135deg, rgb(var(--orbit-gold) / 0.85) 0 2px, transparent 2px 6px)" } as const;
const groupWord = "font-orbit-mono text-[13px] font-medium uppercase tracking-[0.04em] text-orbit-muted";

type Chart = NonNullable<FundingView["chart"]>;

/** The two marked days, drawn in every row so they run the height of the chart. */
function Lines({ chart }: { chart: Chart }) {
  return (
    <span aria-hidden="true" className={PLOT}>
      <span data-line="today" className="absolute inset-y-0 w-px bg-orbit-ink/80" style={{ left: pct(chart.today.x) }} />
      <span data-line="mark" className="absolute inset-y-0 w-0 border-l border-dashed border-orbit-gold" style={{ left: pct(chart.mark.x) }} />
    </span>
  );
}

/** A row of the chart with nothing but its words on the left: a group's name, or that the group is empty. */
function WordRow({ chart, children }: { chart: Chart; children: ReactNode }) {
  return (
    <div className={ROW}>
      <div className="pb-1 pt-4">{children}</div>
      <div className="relative max-[900px]:hidden">
        <Lines chart={chart} />
      </div>
    </div>
  );
}

function Bars({ chart, bars, kind }: { chart: Chart; bars: FundingBar[]; kind: "own" | "shared" }) {
  return (
    <ol className="flex flex-col">
      {bars.map((b) => (
        <li key={b.key} data-bar={kind} data-gold={b.gold || undefined} className={ROW}>
          <div className="flex flex-col gap-0.5 py-2.5 max-[900px]:pb-1">
            <span className="text-[15px] font-semibold leading-[1.35] text-orbit-ink">{b.title}</span>
            {b.meta ? <span className="font-orbit-mono text-[13px] text-orbit-muted">{b.meta}</span> : null}
            <span data-bar-note className={cn("text-[14px] leading-[1.45]", b.gold ? "text-orbit-gold" : "text-orbit-text")}>
              {b.note}
            </span>
          </div>
          <div className="relative min-h-[34px]">
            <Lines chart={chart} />
            {b.x != null ? (
              <span aria-hidden="true" className={PLOT}>
                <span
                  className={cn("absolute left-0 top-1/2 h-[18px] -translate-y-1/2 rounded-[3px]", kind === "shared" ? "border border-orbit-blue/40 bg-orbit-blue/20" : b.gold ? "bg-orbit-gold" : "bg-orbit-blue/70")}
                  style={{ width: pct(b.x) }}
                />
                {b.gapX != null && b.gapX > b.x ? <span data-gap className="absolute top-1/2 h-[18px] -translate-y-1/2 rounded-r-[3px] border border-l-0 border-orbit-gold/60" style={{ left: pct(b.x), width: pct(b.gapX - b.x), ...HATCH }} /> : null}
              </span>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * The chart of the Funding section (profile spec, section 8): a person's own
 * grants, then the programs they help run, each as a bar that stops on the
 * day the award ends. Two lines run down it: today, and the next renewal
 * date (or the next date for a new R01 where there is nothing to renew).
 *
 * The chart is a picture of what each row says in words on its left: the
 * title, the number, the person's part, when it ends and the gap. So the
 * bars and lines are hidden from a screen reader, which reads the rows.
 * `buildFunding` works out every position; this only draws them.
 */
function FundingChart({ chart, firstName, you }: { chart: Chart; firstName: string; you: boolean }) {
  return (
    <div data-funding-chart className="flex flex-col">
      <div aria-hidden="true" className={cn(ROW, "border-b border-orbit-rule")}>
        <span className="max-[900px]:hidden" />
        <div className="relative h-[30px]">
          <div className={PLOT}>
            {chart.years.map((y) => (
              <span key={y.year} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 font-orbit-mono text-[13px] text-orbit-muted" style={{ left: pct(y.x) }}>
                {y.year}
              </span>
            ))}
          </div>
        </div>
      </div>

      <section aria-labelledby="funding-own" data-group="own" className="flex flex-col">
        <WordRow chart={chart}>
          <h3 id="funding-own" className={groupWord}>{you ? "Your own grants" : `${firstName}’s own grants`}</h3>
        </WordRow>
        {chart.own.length ? (
          <Bars chart={chart} bars={chart.own} kind="own" />
        ) : (
          <WordRow chart={chart}>
            <p data-own-none className="text-[14px] text-orbit-text">
              {chart.ownNone}
            </p>
          </WordRow>
        )}
      </section>

      {chart.shared.length ? (
        <section aria-labelledby="funding-shared" data-group="shared" className="flex flex-col">
          <WordRow chart={chart}>
            <h3 id="funding-shared" className={groupWord}>{you ? "Programs you help run" : `Programs ${firstName} helps run`}</h3>
          </WordRow>
          <Bars chart={chart} bars={chart.shared} kind="shared" />
        </section>
      ) : null}

      <p data-legend className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-orbit-rule pt-3 text-[13px] text-orbit-muted">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-[14px] w-px bg-orbit-ink/80" />
          {chart.today.label}
        </span>
        <span data-mark={chart.mark.renewal ? "renewal" : "new"} className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-[14px] w-0 border-l border-dashed border-orbit-gold" />
          {chart.mark.label}
        </span>
        {chart.legend.gold ? (
          <span className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="h-[10px] w-[18px] rounded-[2px] bg-orbit-gold" />
            Ends within a year
          </span>
        ) : null}
        {chart.legend.gap ? (
          <span className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="h-[10px] w-[18px] rounded-[2px] border border-orbit-gold/60" style={HATCH} />
            Time without the grant, if a renewal is funded
          </span>
        ) : null}
        {chart.legend.shared ? (
          <span className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="h-[10px] w-[18px] rounded-[2px] border border-orbit-blue/40 bg-orbit-blue/20" />
            A shared program, kept apart from {you ? "your" : "their"} own grants
          </span>
        ) : null}
      </p>
    </div>
  );
}

/** One column for each note above 900 pixels, so a note alone is not set in a third of the panel. */
const NOTE_COLUMNS: Record<number, string> = { 2: "min-[901px]:grid-cols-2", 3: "min-[901px]:grid-cols-3" };
const NOTE_HEAD = { gap: "text-orbit-gold", bridge: "text-orbit-blue", unseen: "text-orbit-ink" } as const;
const END_TONE = { gold: "font-semibold text-orbit-gold", running: "text-orbit-mint", ended: "text-orbit-text" } as const;
const outside = { target: "_blank", rel: "noopener noreferrer" } as const;

/**
 * The Funding and trials section of the redesigned profile (profile spec,
 * section 8): when the person's own grants end, drawn apart from the
 * programs they help run; three short notes; then the awards and the trials
 * on record.
 *
 * Nothing here is written for the page. The sentences are worked out from
 * stored end dates by the rules in `lib/orbit/people/funding.ts`, and an
 * award or a trial says "Supports" only where the stored answer for a notice
 * in the person's list cites it by number.
 */
export function PersonFunding({ funding, firstName, you = false, show = "all", edit, after, anchor }: { /** The address of an award's own row on the page, where another page links to one. */ anchor?: (key: string) => string; /** The person's own page: each award or study can be corrected in place. */ edit?: { awards?: RowEdit; trials?: RowEdit }; /** Set after each table, inside its section. */ after?: { awards?: ReactNode; trials?: ReactNode }; funding: FundingView; firstName: string; /** The Investigator view sets grants and trials on pages of their own. */ show?: "all" | "grants" | "trials"; /** The page is the person's own: the words speak to them, and `firstName` is not used. */ you?: boolean }) {
  const { chart, notes, awards, trials } = funding;
  const part = you ? "Your part" : "Their part";
  const lead = you ? "Helped find" : "Supports";
  return (
    <div className="flex flex-col gap-[clamp(32px,4.4vw,56px)]" data-funding>
      {show === "trials" ? null : (
      <>
      <section aria-labelledby="profile-funding" className="flex flex-col gap-4">
        <h2 id="profile-funding" className={h2}>
          When the grants end
        </h2>
        <p data-funding-sentence className={cn(body, "max-w-[76ch]")}>
          {funding.sentence}
          {funding.shared ? ` ${funding.shared}` : ""}
        </p>
        {chart ? <FundingChart chart={chart} firstName={firstName} you={you} /> : null}
        {notes.length ? (
          <div data-funding-notes className={cn("grid gap-x-10 gap-y-5 rounded-[12px] bg-orbit-raised px-[clamp(18px,3vw,28px)] py-[clamp(18px,2.4vw,24px)]", NOTE_COLUMNS[notes.length])}>
            {notes.map((n) => (
              <div key={n.id} data-note={n.id} className="flex flex-col gap-1.5">
                <h3 className={cn("text-[15px] font-semibold leading-[1.35]", NOTE_HEAD[n.id])}>{n.head}</h3>
                <p className="max-w-[76ch] text-[14.5px] leading-[1.55] text-orbit-text">{n.text}</p>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <section aria-labelledby="profile-awards" className="flex flex-col gap-4">
        <h2 id="profile-awards" className={h2}>
          NIH awards
        </h2>
        <p className={body}>{awards.line}</p>
        {awards.rows?.length ? (
          <table role="table" className="w-full border-separate border-spacing-0 max-[900px]:block">
            <thead role="rowgroup" className="max-[900px]:hidden">
              <tr role="row">
                {["Award", part, "Funded", "End date"].map((h) => (
                  <th key={h} role="columnheader" scope="col" className={columnHead}>
                    {h}
                  </th>
                ))}
                <EditHead edit={edit?.awards} />
              </tr>
            </thead>
            <tbody role="rowgroup" className="max-[900px]:block">
              {awards.rows.map((r) => (
                <Fragment key={r.key}>
                <tr role="row" id={anchor?.(r.key)} data-award={r.key} className="scroll-mt-24 max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-2.5">
                  <td role="cell" className={cn(td, "min-[901px]:w-[48%]")}>
                    <span className="flex flex-col gap-0.5">
                      {r.href ? (
                        <a href={r.href} {...outside} className={cn("text-[15px] text-orbit-ink", cellLink)}>
                          {r.title}
                        </a>
                      ) : (
                        <span className="text-[15px] text-orbit-ink">{r.title}</span>
                      )}
                      {r.number || r.shared ? <span className="font-orbit-mono text-[13px] text-orbit-muted">{[r.number, r.shared ? "Shared program" : null].filter(Boolean).join(" · ")}</span> : null}
                      {r.corrected ? (
                        <span data-corrected className="text-[13px] font-[560] text-orbit-violet">
                          {r.corrected}
                        </span>
                      ) : null}
                      <SupportsLine row={r} lead={lead} />
                    </span>
                  </td>
                  <td role="cell" data-l={part} className={cn(td, cellLabel, "text-orbit-text")}>
                    {r.part}
                  </td>
                  <td role="cell" data-l="Funded" className={cn(td, cellLabel, "text-orbit-text")}>
                    {r.years ?? "Not on record"}
                  </td>
                  <td role="cell" data-l="End date" data-tone={r.tone} className={cn(td, cellLabel, END_TONE[r.tone])}>
                    {r.ends}
                  </td>
                  <EditCell edit={edit?.awards} id={r.key} />
                </tr>
                <EditUnder edit={edit?.awards} id={r.key} span={5} />
                </Fragment>
              ))}
            </tbody>
          </table>
        ) : null}
        {after?.awards}
      </section>
      </>
      )}

      {show === "grants" ? null : (
      <section id="profile-trials" aria-labelledby="profile-trials-heading" className="flex scroll-mt-6 flex-col gap-4">
        <h2 id="profile-trials-heading" className={h2}>
          Clinical trials
        </h2>
        <p className={body}>{trials.line}</p>
        {trials.rows?.length ? (
          <table role="table" className="w-full border-separate border-spacing-0 max-[900px]:block">
            <thead role="rowgroup" className="max-[900px]:hidden">
              <tr role="row">
                {["Study", "Kind", "Dates", "Status"].map((h) => (
                  <th key={h} role="columnheader" scope="col" className={columnHead}>
                    {h}
                  </th>
                ))}
                <EditHead edit={edit?.trials} />
              </tr>
            </thead>
            <tbody role="rowgroup" className="max-[900px]:block">
              {trials.rows.map((r) => (
                <Fragment key={r.nct}>
                <tr role="row" data-trial={r.nct} className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-2.5">
                  <td role="cell" className={cn(td, "min-[901px]:w-[48%]")}>
                    <span className="flex flex-col gap-0.5">
                      {r.href ? (
                        <a href={r.href} {...outside} className={cn("text-[15px] text-orbit-ink", cellLink)}>
                          {r.title}
                        </a>
                      ) : (
                        <span className="text-[15px] text-orbit-ink">{r.title}</span>
                      )}
                      <span className="text-[13px] text-orbit-muted">
                        <span className="font-orbit-mono">{r.nct}</span>
                        {r.part ? ` · ${r.part}` : ""}
                      </span>
                      {r.corrected ? (
                        <span data-corrected className="text-[13px] font-[560] text-orbit-violet">
                          {r.corrected}
                        </span>
                      ) : null}
                      <SupportsLine row={r} lead={lead} />
                    </span>
                  </td>
                  <td role="cell" data-l="Kind" className={cn(td, cellLabel, "text-orbit-text")}>
                    {r.kind}
                  </td>
                  <td role="cell" data-l="Dates" className={cn(td, cellLabel, "text-orbit-text")}>
                    {r.years ?? "Not on record"}
                  </td>
                  <td role="cell" data-l="Status" data-running={r.running || undefined} className={cn(td, cellLabel, r.running ? "text-orbit-mint" : "text-orbit-text")}>
                    {r.status}
                  </td>
                  <EditCell edit={edit?.trials} id={r.nct} />
                </tr>
                <EditUnder edit={edit?.trials} id={r.nct} span={5} />
                </Fragment>
              ))}
            </tbody>
          </table>
        ) : null}
        {after?.trials}
      </section>
      )}
    </div>
  );
}
