"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  approveAccessAction,
  inviteEmailsAction,
  loadAccessHistoryAction,
  rejectAccessAction,
  resendInvitationAction,
  revokeAccessAction,
  setDatabaseGateAction,
} from "@/app/actions/beta-access-actions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Pill, type PillVariant } from "@/components/ui/pill";
import { Table, TableBody, TableCell, TableFrame, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { STATUS_LABEL, shownStatus, type AccessRow, type ShownStatus } from "@/lib/beta/access";
import type { HistoryLine } from "@/lib/beta/admin";
import type { Summary } from "@/lib/beta/admin-service";
import { conversion, pageCount, viewHref, type Counts, type StatusFilter, type WaitlistView } from "@/lib/beta/admin-view";
import { cn } from "@/lib/utils/cn";

const STATUS_PILL: Record<ShownStatus, PillVariant> = {
  pending: "status-forecasted",
  approved: "status-good",
  invited: "status-good",
  expired: "status-needs-review",
  accepted: "status-open",
  rejected: "status-closed",
  revoked: "status-overdue",
};

const FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "invited", label: "Invited" },
  { value: "accepted", label: "Accepted" },
  { value: "rejected", label: "Rejected" },
  { value: "revoked", label: "Revoked" },
];

const HISTORY_LABEL: Record<string, string> = {
  requested: "Joined the waitlist",
  kept_existing_account: "Kept access: used Prospera before the private beta",
  added_by_administrator: "Added by an administrator",
  approved: "Approved",
  restored: "Access restored",
  invited: "Invitation sent",
  invitation_resent: "Invitation sent again",
  invitation_failed: "Invitation email could not be sent",
  accepted: "Signed in for the first time",
  rejected: "Request rejected",
  revoked: "Access revoked",
  sign_in_link_sent: "Sign-in link emailed, at their request",
  sign_in_link_failed: "Sign-in link could not be emailed",
};

// A fixed place and language, so the server and the browser write the same date.
const DATE = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", year: "numeric" });
const DATE_TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const day = (iso: string | null) => (iso ? DATE.format(new Date(iso)) : "—");

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Confirm = { kind: "reject" | "revoke" | "gate"; ids: string[]; emails: string[]; gateOn?: boolean } | null;

export function WaitlistAdmin({
  view,
  counts,
  rows,
  total,
  now,
  appGate,
  databaseGate,
  delivers,
}: {
  view: WaitlistView;
  counts: Counts;
  rows: AccessRow[];
  total: number;
  /** The server's clock when the page was made, so "expired" reads the same on both sides. */
  now: number;
  /** INVITE_ONLY_MODE. */
  appGate: boolean;
  /** `beta_settings.invite_only`. */
  databaseGate: boolean;
  /** Whether invitation emails are really sent from this environment. */
  delivers: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteList, setInviteList] = useState("");
  const [inviteSend, setInviteSend] = useState(true);
  const [history, setHistory] = useState<{ row: AccessRow; lines: HistoryLine[] | null; error: string | null } | null>(null);

  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const chosen = rows.filter((r) => selected.has(r.id));
  const allChosen = rows.length > 0 && chosen.length === rows.length;
  const pages = pageCount(total);
  const rate = conversion(counts);

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** One sentence for what an action did, and one more for anything it could not do. */
  function report(done: string, summary: Summary) {
    const parts: string[] = [];
    if (summary.changed > 0) parts.push(`${plural(summary.changed, "address", "addresses")} ${done}`);
    if (summary.invited > 0) parts.push(summary.delivered === false ? `${plural(summary.invited, "invitation")} prepared, not emailed from this environment` : `${plural(summary.invited, "invitation")} sent`);
    if (parts.length > 0) toast({ message: `${parts.join(" · ")}.` });
    if (summary.skipped.length > 0) {
      const shown = summary.skipped.slice(0, 3).map((s) => `${s.email} (${s.reason})`);
      toast({ message: `Left as it was: ${shown.join("; ")}${summary.skipped.length > 3 ? `; and ${summary.skipped.length - 3} more` : ""}.`, tone: parts.length === 0 ? "error" : "default", duration: 9000 });
    }
    for (const warning of summary.warnings.slice(0, 3)) toast({ message: warning, tone: "error", duration: 10000 });
  }

  function run(done: string, action: () => Promise<({ ok: true } & Summary) | { ok: false; error: string }>) {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        toast({ message: result.error, tone: "error" });
        return;
      }
      report(done, result);
      setSelected(new Set());
      router.refresh();
    });
  }

  const approveRows = (ids: string[], sendEmail: boolean) => run("approved", () => approveAccessAction({ ids, sendEmail }));
  const resendRows = (ids: string[]) => run("updated", () => resendInvitationAction({ ids }));
  const emailsOf = (ids: string[]) => ids.map((id) => byId.get(id)?.email ?? "").filter(Boolean);

  function confirmed() {
    const current = confirm;
    if (!current) return;
    setConfirm(null);
    if (current.kind === "reject") run("rejected", () => rejectAccessAction({ ids: current.ids }));
    else if (current.kind === "revoke") run("revoked", () => revokeAccessAction({ ids: current.ids }));
    else {
      startTransition(async () => {
        const result = await setDatabaseGateAction({ inviteOnly: Boolean(current.gateOn) });
        toast(result.ok ? { message: `The database gate is now ${current.gateOn ? "on" : "off"}.` } : { message: result.error, tone: "error" });
        router.refresh();
      });
    }
  }

  function sendInvites() {
    const emails = inviteList;
    startTransition(async () => {
      const result = await inviteEmailsAction({ emails, sendEmail: inviteSend });
      if (!result.ok) {
        toast({ message: result.error, tone: "error" });
        return;
      }
      report(inviteSend ? "approved" : "given access", result);
      setInviteOpen(false);
      setInviteList("");
      router.refresh();
    });
  }

  async function openHistory(row: AccessRow) {
    setHistory({ row, lines: null, error: null });
    const result = await loadAccessHistoryAction({ id: row.id });
    setHistory((current) => (current && current.row.id === row.id ? { row, lines: result.ok ? result.lines : [], error: result.ok ? null : result.error } : current));
  }

  const exportHref = viewHref(view, { page: 1 }, "/admin/waitlist/export");
  const gatesAgree = appGate === databaseGate;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-h1 font-semibold tracking-[-0.02em] text-ink">Waitlist</h1>
          <p className="mb-0 mt-1 text-body text-ink-muted">Who has asked to use Prospera during the private beta, and who has been let in.</p>
        </div>
        <div className="flex items-center gap-2">
          <a href={exportHref} className="inline-flex h-9 items-center rounded-control border border-line-control bg-card px-3.5 text-body font-medium text-ink hover:bg-canvas">
            Export CSV
          </a>
          <Button onClick={() => setInviteOpen(true)}>Invite someone</Button>
        </div>
      </header>

      <section aria-label="Private beta switches" className={cn("rounded-card border px-5 py-3.5 text-dense", gatesAgree ? "border-line bg-card text-ink-body" : "border-warning bg-warning-tint text-ink")}>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <span>
            Invite-only mode: <strong className="font-semibold text-ink">{appGate ? "On" : "Off"}</strong> <span className="text-ink-muted">(INVITE_ONLY_MODE)</span>
          </span>
          <span>
            Database gate: <strong className="font-semibold text-ink">{databaseGate ? "On" : "Off"}</strong>
          </span>
          {!delivers ? (
            <span className="text-ink-muted">
              Invitation emails are not sent from this environment.{" "}
              <a href="/admin/waitlist/invitation-preview" target="_blank" rel="noreferrer" className="font-medium">
                Preview the invitation
              </a>
            </span>
          ) : (
            <a href="/admin/waitlist/invitation-preview" target="_blank" rel="noreferrer" className="font-medium">
              Preview the invitation
            </a>
          )}
        </div>
        {!gatesAgree ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-3">
            <p className="m-0 max-w-[720px]">
              {appGate
                ? "The app is invite-only, but the database is letting every signed-in account read data. Turn the database gate on so an account without access can read nothing."
                : "The app is open to every account, but the database still only serves approved accounts, so a new person would see empty screens. Turn the database gate off to finish opening Prospera."}
            </p>
            <Button size={32} variant="secondary" disabled={pending} onClick={() => setConfirm({ kind: "gate", ids: [], emails: [], gateOn: appGate })}>
              Turn the database gate {appGate ? "on" : "off"}
            </Button>
          </div>
        ) : null}
      </section>

      <dl className="m-0 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {[
          { label: "Total requests", value: counts.total },
          { label: "Pending requests", value: counts.pending },
          { label: "Approved users", value: counts.approved },
          { label: "Invitations sent", value: counts.invitationsSent },
          { label: "Accepted invitations", value: counts.invitationsAccepted },
          { label: "Invitation to acceptance", value: rate === null ? "—" : `${rate}%` },
        ].map((m) => (
          <div key={m.label} className="rounded-card border border-line bg-card px-4 py-3.5">
            <dt className="text-meta text-ink-muted">{m.label}</dt>
            <dd className="m-0 mt-1 text-stat font-semibold text-ink">{m.value}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filter by status" className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => (
            <Link
              key={f.value}
              href={viewHref(view, { status: f.value })}
              aria-current={view.status === f.value ? "page" : undefined}
              className={cn(
                "inline-flex h-8 items-center rounded-full border px-3 text-dense font-medium",
                view.status === f.value ? "border-navy bg-navy text-white hover:text-white" : "border-line-control bg-card text-ink-body hover:bg-canvas hover:text-ink",
              )}
            >
              {f.label}
            </Link>
          ))}
        </nav>
        <form action="/admin/waitlist" method="get" role="search" className="flex items-center gap-2">
          {view.status !== "all" ? <input type="hidden" name="status" value={view.status} /> : null}
          {view.sort !== "newest" ? <input type="hidden" name="sort" value={view.sort} /> : null}
          <label htmlFor="waitlist-search" className="sr-only">
            Search by email
          </label>
          <Input id="waitlist-search" name="q" type="search" defaultValue={view.q} placeholder="Search by email" className="w-[240px]" maxLength={100} />
          <Button type="submit" variant="secondary">
            Search
          </Button>
          {view.q ? (
            <Link href={viewHref(view, { q: "" })} className="text-dense font-medium">
              Clear
            </Link>
          ) : null}
        </form>
      </div>

      <TableFrame
        title={
          chosen.length > 0 ? (
            <span className="font-medium text-ink">{plural(chosen.length, "address", "addresses")} selected</span>
          ) : (
            <span className="text-ink-muted">
              {plural(total, "address", "addresses")}
              {view.q ? ` matching “${view.q}”` : ""}
            </span>
          )
        }
        aside={
          chosen.length > 0 ? (
            <>
              <Button size={32} disabled={pending} onClick={() => approveRows(chosen.map((r) => r.id), true)}>
                Approve and invite
              </Button>
              <Button size={32} variant="secondary" disabled={pending} onClick={() => setConfirm({ kind: "reject", ids: chosen.map((r) => r.id), emails: chosen.map((r) => r.email) })}>
                Reject
              </Button>
              <Button size={32} variant="destructive-outline" disabled={pending} onClick={() => setConfirm({ kind: "revoke", ids: chosen.map((r) => r.id), emails: chosen.map((r) => r.email) })}>
                Revoke
              </Button>
              <Button size={32} variant="quiet" onClick={() => setSelected(new Set())}>
                Clear
              </Button>
            </>
          ) : (
            <Link href={viewHref(view, { sort: view.sort === "newest" ? "oldest" : "newest" })} className="font-medium">
              Requested: {view.sort === "newest" ? "newest first" : "oldest first"}
            </Link>
          )
        }
      >
        {rows.length === 0 ? (
          <div className="p-5">
            <EmptyState
              title={view.q || view.status !== "all" ? "Nothing matches" : "Nobody has asked yet"}
              description={view.q || view.status !== "all" ? "Try another search or status." : "Requests from the waitlist page appear here. You can also invite someone directly."}
              actions={view.q || view.status !== "all" ? <Link href="/admin/waitlist" className="text-dense font-medium">Show everyone</Link> : <Button onClick={() => setInviteOpen(true)}>Invite someone</Button>}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table className="min-w-[1100px]">
              <TableHead>
                <tr>
                  <TableHeaderCell first className="w-[44px]">
                    <Checkbox aria-label="Select every address on this page" checked={allChosen} onChange={() => setSelected(allChosen ? new Set() : new Set(rows.map((r) => r.id)))} />
                  </TableHeaderCell>
                  <TableHeaderCell>Email address</TableHeaderCell>
                  <TableHeaderCell className="w-[124px]" aria-sort={view.sort === "newest" ? "descending" : "ascending"}>
                    <Link href={viewHref(view, { sort: view.sort === "newest" ? "oldest" : "newest" })} className="font-medium text-ink hover:text-ink">
                      Requested {view.sort === "newest" ? "↓" : "↑"}
                    </Link>
                  </TableHeaderCell>
                  <TableHeaderCell className="w-[150px]">Status</TableHeaderCell>
                  <TableHeaderCell className="w-[116px]">Invited</TableHeaderCell>
                  <TableHeaderCell className="w-[116px]">Accepted</TableHeaderCell>
                  <TableHeaderCell className="w-[300px]" align="right">
                    Actions
                  </TableHeaderCell>
                </tr>
              </TableHead>
              <TableBody>
                {rows.map((row) => {
                  const status = shownStatus(row, now);
                  const waiting = status === "approved" || status === "invited" || status === "expired";
                  return (
                    <TableRow key={row.id} selected={selected.has(row.id)}>
                      <TableCell first>
                        <Checkbox aria-label={`Select ${row.email}`} checked={selected.has(row.id)} onChange={() => toggle(row.id)} />
                      </TableCell>
                      <TableCell>
                        <div className="truncate font-medium text-ink" title={row.email}>
                          {row.email}
                        </div>
                        <div className="text-meta text-ink-muted">
                          {row.source === "manual" ? "Invited directly" : row.source === "existing_account" ? "Had an account before the beta" : "Joined the waitlist"}
                          {row.request_count > 1 ? ` · asked ${row.request_count} times` : ""}
                        </div>
                      </TableCell>
                      <TableCell className="text-dense text-ink-body">{day(row.created_at)}</TableCell>
                      <TableCell>
                        <Pill variant={STATUS_PILL[status]}>{STATUS_LABEL[status]}</Pill>
                      </TableCell>
                      <TableCell className="text-dense text-ink-body">
                        {day(row.invited_at)}
                        {row.invite_send_count > 1 ? <span className="text-ink-muted"> · {row.invite_send_count}×</span> : null}
                      </TableCell>
                      <TableCell className="text-dense text-ink-body">{day(row.accepted_at)}</TableCell>
                      <TableCell align="right">
                        <div className="flex items-center justify-end gap-1">
                          {status === "pending" || status === "rejected" || (status === "revoked" && !row.user_id) ? (
                            <Button size={28} variant="secondary" disabled={pending} onClick={() => approveRows([row.id], true)}>
                              Approve and invite
                            </Button>
                          ) : null}
                          {status === "revoked" && row.user_id ? (
                            <Button size={28} variant="secondary" disabled={pending} onClick={() => approveRows([row.id], false)}>
                              Restore access
                            </Button>
                          ) : null}
                          {waiting ? (
                            <Button size={28} variant="secondary" disabled={pending} onClick={() => resendRows([row.id])}>
                              {row.invite_send_count === 0 ? "Send invitation" : "Resend invitation"}
                            </Button>
                          ) : null}
                          {status === "pending" ? (
                            <Button size={28} variant="quiet" disabled={pending} onClick={() => setConfirm({ kind: "reject", ids: [row.id], emails: [row.email] })}>
                              Reject
                            </Button>
                          ) : null}
                          {waiting || status === "accepted" ? (
                            <Button size={28} variant="quiet" className="hover:text-danger" disabled={pending} onClick={() => setConfirm({ kind: "revoke", ids: [row.id], emails: [row.email] })}>
                              Revoke
                            </Button>
                          ) : null}
                          <Button size={28} variant="quiet" onClick={() => openHistory(row)}>
                            History
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </TableFrame>

      {pages > 1 ? (
        <nav aria-label="Pages" className="flex items-center justify-between text-dense text-ink-muted">
          <span>
            Page {Math.min(view.page, pages)} of {pages}
          </span>
          <span className="flex items-center gap-2">
            {view.page > 1 ? (
              <Link href={viewHref(view, { page: view.page - 1 })} className="inline-flex h-8 items-center rounded-control border border-line-control bg-card px-3 font-medium text-ink hover:bg-canvas hover:text-ink">
                Previous
              </Link>
            ) : null}
            {view.page < pages ? (
              <Link href={viewHref(view, { page: view.page + 1 })} className="inline-flex h-8 items-center rounded-control border border-line-control bg-card px-3 font-medium text-ink hover:bg-canvas hover:text-ink">
                Next
              </Link>
            ) : null}
          </span>
        </nav>
      ) : null}

      <Dialog
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite someone"
        description="Give people access without asking them to join the waitlist. Add one address or several, separated by commas, spaces or new lines."
        footer={
          <>
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button disabled={pending || !inviteList.trim()} onClick={sendInvites}>
              {inviteSend ? "Approve and invite" : "Give access"}
            </Button>
          </>
        }
      >
        <label htmlFor="waitlist-invite-list" className="sr-only">
          Email addresses
        </label>
        <Textarea id="waitlist-invite-list" rows={5} value={inviteList} onChange={(e) => setInviteList(e.target.value)} placeholder="name@ucsf.edu, colleague@example.org" autoFocus />
        <label className="mt-3 flex items-start gap-2.5 text-dense text-ink-body">
          <Checkbox checked={inviteSend} onChange={(e) => setInviteSend(e.target.checked)} className="mt-0.5" />
          <span>
            Email them the invitation
            <span className="block text-meta text-ink-muted">Leave this off to give access quietly. They can then sign in with that address whenever you tell them to.</span>
          </span>
        </label>
      </Dialog>

      <Dialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={
          confirm?.kind === "revoke"
            ? `Revoke access for ${plural(confirm.ids.length, "address", "addresses")}?`
            : confirm?.kind === "reject"
              ? `Reject ${plural(confirm.ids.length, "request")}?`
              : `Turn the database gate ${confirm?.gateOn ? "on" : "off"}?`
        }
        description={
          confirm?.kind === "revoke"
            ? "They are shut out of Prospera straight away, in a session that is already open too. You can restore access later."
            : confirm?.kind === "reject"
              ? "They are not told. You can approve them later if you change your mind."
              : confirm?.gateOn
                ? "From now on the database serves data only to accounts with accepted access. Everyone on this list as Accepted keeps working as before."
                : "From now on the database serves data to every signed-in account, as it did before the private beta. Do this only when Prospera is opening to everyone."
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button variant={confirm?.kind === "gate" && confirm.gateOn ? "primary" : "destructive"} onClick={confirmed}>
              {confirm?.kind === "revoke" ? "Revoke access" : confirm?.kind === "reject" ? "Reject" : `Turn it ${confirm?.gateOn ? "on" : "off"}`}
            </Button>
          </>
        }
      >
        {confirm && confirm.emails.length > 0 ? (
          <ul className="m-0 max-h-[180px] list-none overflow-y-auto p-0 text-dense text-ink">
            {emailsOf(confirm.ids).map((email) => (
              <li key={email} className="truncate py-0.5">
                {email}
              </li>
            ))}
          </ul>
        ) : null}
      </Dialog>

      <Dialog open={history !== null} onClose={() => setHistory(null)} title={history ? `History · ${history.row.email}` : "History"} width={520} footer={<Button variant="secondary" onClick={() => setHistory(null)}>Close</Button>}>
        {history?.error ? <p className="m-0 text-dense text-danger">{history.error}</p> : null}
        {history && history.lines === null ? <p className="m-0 text-dense text-ink-muted">Loading…</p> : null}
        {history?.lines && history.lines.length === 0 && !history.error ? <p className="m-0 text-dense text-ink-muted">Nothing recorded yet.</p> : null}
        {history?.lines && history.lines.length > 0 ? (
          <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
            {history.lines.map((line) => (
              <li key={line.id} className="border-b border-line-row pb-2.5 last:border-b-0 last:pb-0">
                <div className="text-dense font-medium text-ink">{HISTORY_LABEL[line.action] ?? line.action}</div>
                <div className="text-meta text-ink-muted">
                  {DATE_TIME.format(new Date(line.at))} PT{line.actorEmail ? ` · ${line.actorEmail}` : ""}
                  {line.detail.delivered === false ? " · not emailed from that environment" : ""}
                </div>
              </li>
            ))}
          </ol>
        ) : null}
      </Dialog>
    </div>
  );
}
