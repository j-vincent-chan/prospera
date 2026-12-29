/**
 * What a person has corrected on their own record (profile spec, section
 * 12), as the office that gave them the link sees it: each change named and
 * marked "Corrected by {first}, {date}", with what the source says beside
 * it. The change is already laid over the profile; this says so.
 *
 * Nothing here is a judgement about the person. Every line is a record, the
 * value they gave and the value the source holds.
 */
import type { ProfileTab } from "@/lib/orbit/people/profile";
import type { Applied, RecordKind } from "@/lib/orbit/record/rules";
import { quiet } from "@/components/orbit/opportunity/styles";
import { cn } from "@/lib/utils/cn";

const overline = "font-orbit-mono text-[13px] font-medium uppercase tracking-[0.05em]";

export const PAPER_KIND: readonly RecordKind[] = ["paper"];
export const FUNDING_KINDS: readonly RecordKind[] = ["grant", "trial"];

const count = (n: number): string => (n === 1 ? "one thing" : `${n} things`);

/** The changes to one section's records, above that section. Nothing where there is none. */
export function PersonCorrections({ applied, firstName, kinds }: { applied: readonly Applied[]; firstName: string; kinds: readonly RecordKind[] }) {
  const rows = applied.filter((a) => kinds.includes(a.kind));
  if (!rows.length) return null;
  return (
    <section aria-labelledby="profile-corrected" data-corrections className="mb-[clamp(24px,3.4vw,40px)] rounded-[10px] border border-orbit-rule p-[clamp(14px,2.2vw,20px)]">
      <h2 id="profile-corrected" className={cn(overline, "m-0 text-orbit-violet")}>
        Corrected by {firstName}
      </h2>
      <p className="mb-0 mt-2 max-w-[760px] text-[14.5px] leading-normal text-orbit-text">
        {firstName} changed {count(rows.length)} on their own record page. This page shows the record with {rows.length === 1 ? "that change" : "those changes"}. Atlas has not taken {rows.length === 1 ? "it" : "them"} in yet, so matching still reads the record as the source has it.
      </p>
      <ul className="m-0 mt-3 list-none border-t border-orbit-rule p-0">
        {rows.map((a) => (
          <li key={a.id} data-correction={a.field} className="border-b border-orbit-rule py-2.5 last:border-b-0 last:pb-0">
            <p className="m-0 text-[15px] font-semibold leading-snug text-orbit-ink">{a.label}</p>
            <p className="mb-0 mt-0.5 text-[14.5px] leading-normal text-orbit-text">{a.line}</p>
            <p className="mb-0 mt-0.5 text-[13px] font-[560] text-orbit-violet">{a.mark}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One line on Overview, with the way to the sections that show the changes. */
export function CorrectionsNote({ applied, firstName, go }: { applied: readonly Applied[]; firstName: string; go: (tab: ProfileTab) => void }) {
  if (!applied.length) return null;
  const papers = applied.some((a) => a.kind === "paper");
  const funding = applied.some((a) => a.kind !== "paper");
  return (
    <div data-corrections-note>
      <p className="m-0 max-w-[820px] text-[14.5px] leading-normal text-orbit-text">
        <b className="font-semibold text-orbit-violet">Corrected by {firstName}.</b> {firstName} changed {count(applied.length)} on their own record page, and this page shows the record with {applied.length === 1 ? "that change" : "those changes"}. Atlas has not taken {applied.length === 1 ? "it" : "them"} in yet.
      </p>
      <div className="-ml-1 flex flex-wrap gap-x-4">
        {papers ? (
          <button type="button" onClick={() => go("research")} className={quiet}>
            See it under Research
          </button>
        ) : null}
        {funding ? (
          <button type="button" onClick={() => go("funding")} className={quiet}>
            See it under Funding and trials
          </button>
        ) : null}
      </div>
    </div>
  );
}
