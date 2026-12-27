import { describe, expect, it } from "vitest";
import type { AccessRow } from "@/lib/beta/access";
import { accessCsv, csvCell, CSV_HEADER } from "@/lib/beta/csv";
import { conversion, likePattern, pageCount, PAGE_SIZE, parseView, viewHref } from "@/lib/beta/admin-view";

const base: AccessRow = {
  id: "1",
  email: "ada@ucsf.edu",
  normalized_email: "ada@ucsf.edu",
  status: "invited",
  source: "waitlist",
  created_at: "2026-12-20T10:00:00.000Z",
  last_requested_at: "2026-12-20T10:00:00.000Z",
  request_count: 2,
  approved_at: "2026-12-21T10:00:00.000Z",
  invited_at: "2026-12-21T10:00:01.000Z",
  invite_expires_at: "2027-01-20T10:00:01.000Z",
  invite_send_count: 1,
  accepted_at: null,
  rejected_at: null,
  revoked_at: null,
  user_id: null,
};

describe("the export", () => {
  it("makes a cell that would start a formula into plain text", () => {
    for (const bad of ["=HYPERLINK(\"http://evil.example\")", "+1+1", "-2+3", "@SUM(A1)", "\t=1", "\r=1"]) expect(csvCell(bad).startsWith(`"'`), bad).toBe(true);
    expect(csvCell("=cmd|' /C calc'!A0@example.org")).toBe(`"'=cmd|' /C calc'!A0@example.org"`);
    expect(csvCell("ada@ucsf.edu")).toBe('"ada@ucsf.edu"');
  });

  it("quotes every cell, doubles a quote mark, and keeps a comma or a line break inside its cell", () => {
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell("a,b\nc")).toBe('"a,b\nc"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(3)).toBe('"3"');
  });

  it("is one header line and one line per address, with nothing about the account behind it", () => {
    const csv = accessCsv([base, { ...base, id: "2", email: "=1+1@evil.example", status: "pending" }]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).trimEnd().split("\r\n");
    expect(lines.length).toBe(3);
    expect(lines[0]).toBe(CSV_HEADER.map((h) => `"${h}"`).join(","));
    expect(lines[1].startsWith('"ada@ucsf.edu","invited","waitlist","2026-12-20T10:00:00.000Z","2"')).toBe(true);
    expect(lines[2].startsWith(`"'=1+1@evil.example","pending"`)).toBe(true);
    expect(CSV_HEADER).not.toContain("user_id");
    expect(CSV_HEADER).not.toContain("id");
  });
});

describe("the administrators' table, as an address", () => {
  it("reads the search, status, sort and page, and ignores anything it does not know", () => {
    expect(parseView({})).toEqual({ q: "", status: "all", sort: "newest", page: 1 });
    expect(parseView({ q: "  Ada@UCSF ", status: "pending", sort: "oldest", page: "3" })).toEqual({ q: "ada@ucsf", status: "pending", sort: "oldest", page: 3 });
    expect(parseView({ status: "everything", sort: "sideways", page: "-4" })).toEqual({ q: "", status: "all", sort: "newest", page: 1 });
    expect(parseView({ status: ["revoked", "pending"], page: "abc" })).toEqual({ q: "", status: "revoked", sort: "newest", page: 1 });
    expect(parseView({ q: "x".repeat(500) }).q.length).toBe(100);
  });

  it("writes the address back, and a new search or filter starts at page one", () => {
    const view = parseView({ q: "ada", status: "pending", page: "4" });
    expect(viewHref(view, { page: 5 })).toBe("/admin/waitlist?q=ada&status=pending&page=5");
    expect(viewHref(view, { status: "all" })).toBe("/admin/waitlist?q=ada");
    expect(viewHref(parseView({}))).toBe("/admin/waitlist");
    expect(viewHref(view, {}, "/admin/waitlist/export")).toBe("/admin/waitlist/export?q=ada&status=pending");
  });

  it("searches for what was typed, not for a pattern", () => {
    expect(likePattern("a_b%c\\d")).toBe("%a\\_b\\%c\\\\d%");
  });

  it("counts pages and the share of invitations accepted", () => {
    expect(pageCount(0)).toBe(1);
    expect(pageCount(PAGE_SIZE)).toBe(1);
    expect(pageCount(PAGE_SIZE + 1)).toBe(2);
    expect(conversion({ invitationsSent: 0, invitationsAccepted: 0 })).toBeNull();
    expect(conversion({ invitationsSent: 8, invitationsAccepted: 6 })).toBe(75);
  });
});
