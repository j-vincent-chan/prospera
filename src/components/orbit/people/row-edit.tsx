import type { ReactNode } from "react";
import { td } from "@/components/orbit/opportunity/styles";
import { columnHead } from "@/components/orbit/people/profile-parts";
import { cn } from "@/lib/utils/cn";

/**
 * Lets a table of records be corrected in place. The person's own pages pass
 * one (`me-record-edit.tsx`); the office's profile passes none, and its
 * tables are then exactly as they were, with no extra column.
 */
export type RowEdit = {
  /** The extra column's heading, read out and not shown. */
  head: string;
  /** In the row's last cell: the button that opens its form. Null where that record cannot be changed. */
  button: (key: string) => ReactNode;
  /** Under the row, across the table: the changes made to it, and its form while that is open. Null for nothing. */
  under: (key: string) => ReactNode;
};

export function EditHead({ edit }: { edit?: RowEdit }) {
  return edit ? (
    <th role="columnheader" scope="col" className={cn(columnHead, "pr-0")}>
      <span className="sr-only">{edit.head}</span>
    </th>
  ) : null;
}

export function EditCell({ edit, id }: { edit?: RowEdit; id: string }) {
  return edit ? (
    <td role="cell" data-edit-cell className={cn(td, "pr-0 min-[901px]:w-[1%] min-[901px]:whitespace-nowrap min-[901px]:text-right")}>
      {edit.button(id)}
    </td>
  ) : null;
}

/** A row of its own under the record. Nothing where there is nothing to say. */
export function EditUnder({ edit, id, span }: { edit?: RowEdit; id: string; span: number }) {
  const under = edit?.under(id);
  return under ? (
    <tr role="row" data-edit-under={id} className="max-[900px]:block">
      <td role="cell" colSpan={span} className="pb-4 max-[900px]:block">
        {under}
      </td>
    </tr>
  ) : null;
}
