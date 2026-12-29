import type { Brief } from "@/lib/orbit/opportunity/brief";
import { cn } from "@/lib/utils/cn";

/**
 * The parts of an opportunity's page that are the funder's alone: its facts,
 * what it wants and turns away, and its dates. The strategists' page and the
 * investigator's both draw them. Nothing here takes a person, and nothing
 * here may import the words for how close a fit is: this file is part of
 * what an investigator's browser loads.
 */
export const heading = "font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink";

export const chevron = (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="flex-none transition-transform group-open:rotate-180">
    <path d="M2.5 4.5 6 8l3.5-3.5" />
  </svg>
);

/** Six arcs, clockwise from the top right, and where each one's name goes. */
export const ARCS: ReadonlyArray<{ d: string; x: number; y: number; end?: boolean }> = [
  { d: "M175.3 39.2A76 76 0 0 1 233 72.5", x: 219, y: 36 },
  { d: "M238.3 81.7A76 76 0 0 1 238.3 148.3", x: 256, y: 119 },
  { d: "M233 157.5A76 76 0 0 1 175.3 190.8", x: 219, y: 204 },
  { d: "M164.7 190.8A76 76 0 0 1 107 157.5", x: 121, y: 204, end: true },
  { d: "M101.7 148.3A76 76 0 0 1 101.7 81.7", x: 84, y: 119, end: true },
  { d: "M107 72.5A76 76 0 0 1 164.7 39.2", x: 121, y: 36, end: true },
];

export function FactStrip({ strip }: { strip: Brief["strip"] }) {
  return (
    <dl aria-label="Key facts" className="grid grid-cols-[repeat(auto-fit,minmax(min(150px,100%),1fr))] gap-x-7 gap-y-5 border-y border-orbit-line pb-[18px] pt-4 min-[901px]:grid-cols-5">
      {strip.map((f) => (
        <div key={f.label}>
          <dt className="text-[14px] text-orbit-muted">{f.label}</dt>
          <dd className="mt-0.5">
            <span className={cn("block font-orbit-serif text-[clamp(23px,2.05vw,30px)] leading-[1.2] tracking-[-0.025em]", f.tone === "check" ? "text-orbit-amber" : "text-orbit-ink")}>{f.value}</span>
            {f.note ? <span className="mt-1.5 block text-[14px] leading-[1.45] text-orbit-text">{f.note}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const cross = (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" strokeWidth="2.6" strokeLinecap="round" className="mt-[5px] flex-none stroke-orbit-amber">
    <path d="M5 5l14 14M19 5 5 19" />
  </svg>
);

/** What it wants and what it turns away, in the notice's own words. Absent where the text on file says neither. */
export function WantsSection({ brief, noticeUrl }: { brief: Pick<Brief, "topics" | "turnedAway" | "turnedAwayMore">; noticeUrl: string | null }) {
  const away = brief.turnedAway.length > 0 || brief.turnedAwayMore;
  if (!brief.topics.length && !away) return null;
  const read = noticeUrl ? (
    <a href={noticeUrl} target="_blank" rel="noreferrer" className="text-orbit-blue underline-offset-4 hover:underline">
      Read them in the notice
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  ) : (
    "They are listed in the notice"
  );
  return (
    <section aria-labelledby="orbit-wants-heading" className="flex flex-col gap-6 pt-12">
      <div className="flex flex-col gap-1.5">
        <h2 id="orbit-wants-heading" className={heading}>
          What the funder is looking for
        </h2>
        <p className="text-[15px] text-orbit-muted">In the notice’s own words, shortened.</p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(440px,100%),1fr))] gap-x-16 gap-y-9">
        {brief.topics.length ? (
          <div className="flex flex-col">
            <h3 className="border-b border-orbit-mint pb-3 text-[17px] font-semibold text-orbit-mint">What it wants to fund</h3>
            {brief.topics.map((t) => (
              <div key={t.heading} className="border-b border-orbit-rule py-3.5">
                <h4 className="text-[17px] font-semibold leading-[1.4] text-orbit-ink">{t.heading}</h4>
                <p className="mt-0.5 text-[15px] text-orbit-text">{t.text}</p>
              </div>
            ))}
          </div>
        ) : null}
        {away ? (
          <div className="flex flex-col">
            <h3 className="border-b border-orbit-amber pb-3 text-[17px] font-semibold text-orbit-amber">What it will turn away</h3>
            <ul className="flex flex-col text-[16px] text-orbit-ink">
              {brief.turnedAway.map((t) => (
                <li key={t} className="flex gap-3.5 border-b border-orbit-rule py-3">
                  {cross}
                  <span>{t}</span>
                </li>
              ))}
            </ul>
            {brief.turnedAwayMore ? (
              <p className="pt-3 text-[15px] text-orbit-muted">
                {brief.turnedAway.length ? "There are more." : "The notice lists kinds of application it will not review."} {read}.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

const cell = "border-b border-orbit-rule py-3 pr-4 text-left";
const head = "border-b border-orbit-line pb-2.5 pr-4 text-left text-[13.5px] font-medium text-orbit-muted";

export function DatesSection({ brief }: { brief: Pick<Brief, "dates" | "cycles"> }) {
  const { dates, cycles } = brief;
  if (!dates.length) return null;
  const calls = cycles.some((c) => c.call);
  const renewals = cycles.some((c) => c.renewal);
  return (
    <section aria-labelledby="orbit-dates-heading" className="flex flex-col gap-5 pt-12">
      <h2 id="orbit-dates-heading" className={heading}>
        Dates that matter
      </h2>
      <ol className="grid grid-cols-[repeat(auto-fit,minmax(min(190px,100%),1fr))] gap-y-7">
        {dates.map((d, i) => (
          <li key={`${d.iso}-${d.text}`} className="pr-6">
            <div aria-hidden="true" className={cn("mb-3 flex h-3 items-center", i < dates.length - 1 && "-mr-6")}>
              {d.kind === "office" ? <span className="size-[9px] flex-none rotate-45 border-[1.5px] border-orbit-amber" /> : <span className="size-[11px] flex-none rounded-full bg-orbit-blue" />}
              {i < dates.length - 1 ? <span className="h-px flex-1 bg-orbit-line" /> : null}
            </div>
            <b className={cn("block font-orbit-serif text-[25px] font-[450] leading-[1.2] tracking-[-0.02em]", d.urgent ? "text-orbit-amber" : "text-orbit-ink")}>{d.day}</b>
            <p className="mt-1 text-[14.5px] leading-[1.45] text-orbit-text">{d.text}</p>
          </li>
        ))}
      </ol>
      {cycles.length ? (
        <details className="group border-y border-orbit-rule">
          <summary className="flex min-h-[52px] cursor-pointer list-none items-center gap-2 text-[15px] font-semibold text-orbit-blue marker:hidden [&::-webkit-details-marker]:hidden">
            Compare the next {cycles.length === 2 ? "two" : "three"} rounds
            {chevron}
          </summary>
          <div className="overflow-x-auto pb-4">
            <table className="w-full min-w-[640px] border-separate border-spacing-0 text-[15px] text-orbit-text">
              <thead>
                <tr>
                  <th scope="col" className={head}>New applications</th>
                  {renewals ? <th scope="col" className={head}>Renewal, resubmission</th> : null}
                  {calls ? <th scope="col" className={head}>Large budget: contact NIH by</th> : null}
                  <th scope="col" className={head}>Reviewed</th>
                  <th scope="col" className={head}>Earliest start</th>
                </tr>
              </thead>
              <tbody>
                {cycles.map((c) => (
                  <tr key={c.due}>
                    <th scope="row" className={cn(cell, "font-semibold text-orbit-ink")}>{c.due}</th>
                    {renewals ? <td className={cell}>{c.renewal ?? "Not listed"}</td> : null}
                    {calls ? <td className={cn(cell, (c.call === "Today" || c.call === "Passed") && "text-orbit-amber")}>{c.call}</td> : null}
                    <td className={cell}>{c.review ?? "Not listed"}</td>
                    <td className={cell}>{c.start ?? "Not listed"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </section>
  );
}
