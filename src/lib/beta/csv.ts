/**
 * The administrators' export of the private beta's list.
 *
 * Email addresses come from a public form, so a cell is never trusted: one
 * that starts with a character a spreadsheet reads as the start of a formula
 * (`=`, `+`, `-`, `@`, a tab or a carriage return) gets an apostrophe in
 * front, which a spreadsheet shows as plain text. Every cell is quoted.
 */
import type { AccessRow } from "@/lib/beta/access";

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: string | number | null | undefined): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export const CSV_HEADER = ["email", "status", "source", "requested_at", "times_requested", "approved_at", "invited_at", "invitations_sent", "invitation_expires_at", "accepted_at", "rejected_at", "revoked_at"] as const;

export function accessCsv(rows: AccessRow[]): string {
  const lines = [CSV_HEADER.map(csvCell).join(",")];
  for (const r of rows) {
    lines.push(
      [r.email, r.status, r.source, r.created_at, r.request_count, r.approved_at, r.invited_at, r.invite_send_count, r.invite_expires_at, r.accepted_at, r.rejected_at, r.revoked_at].map(csvCell).join(","),
    );
  }
  // A byte-order mark, so a spreadsheet reads the file as UTF-8; CRLF line ends, as the CSV standard asks.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
