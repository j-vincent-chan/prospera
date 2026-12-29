import Link from "next/link";
import { Fragment } from "react";
import type { Support } from "@/lib/orbit/people/papers";

/** Class strings the sections of the redesigned profile share. */
export const h2 = "font-orbit-serif text-[21px] font-[500] leading-[1.3] tracking-[-0.012em] text-orbit-ink";
export const body = "text-[15px] leading-[1.55] text-orbit-text";
export const small = "text-[13px] leading-[1.5] text-orbit-muted";
/** The small label over each part of the evidence, at the smallest size the profile sets text in. */
export const partHead = "font-orbit-mono text-[13px] font-medium uppercase leading-[1.45] tracking-[0.05em] text-orbit-muted";
/** The table's small labels, as Orbit's tables set them (`opportunity/styles.ts`), at the smallest size the profile sets text in. */
export const columnHead = "border-b border-orbit-line pb-[9px] pr-4 text-left align-bottom font-orbit-mono text-[13px] font-medium uppercase leading-normal tracking-[0.04em] text-orbit-muted";
export const cellLabel = "max-[900px]:before:mr-2 max-[900px]:before:font-orbit-mono max-[900px]:before:text-[13px] max-[900px]:before:font-medium max-[900px]:before:uppercase max-[900px]:before:text-orbit-muted max-[900px]:before:content-[attr(data-l)]";
/** A link inside a table cell: a full-height target where the table is read by touch. */
export const cellLink = "hover:underline hover:underline-offset-4 max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center";

/**
 * "Supports: {notice}, {notice} and 2 more" under a paper, an award or a
 * trial. Each notice is one in the person's list whose stored answer cites
 * the record, and links to that evidence. Nothing is shown where there is
 * none.
 */
export function SupportsLine({ row, lead = "Supports" }: { row: { supports: readonly Support[]; supportsMore: number }; /** The word before the notices. */ lead?: string }) {
  if (!row.supports.length) return null;
  return (
    // Written as one sentence, with its spaces, so it reads the same aloud and when copied.
    <span data-supports className="text-[13px] leading-[1.5] text-orbit-mint">
      {`${lead}: `}
      {row.supports.map((s, i) => (
        <Fragment key={s.opportunityId}>
          <Link href={s.href} title={s.title} className="underline decoration-orbit-mint/40 underline-offset-4 hover:decoration-orbit-mint max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center">
            {s.short}
          </Link>
          {i < row.supports.length - 1 ? ", " : ""}
        </Fragment>
      ))}
      {row.supportsMore ? ` and ${row.supportsMore} more` : null}
    </span>
  );
}
