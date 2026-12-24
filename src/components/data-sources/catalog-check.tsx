import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { CatalogSyncHealth, ChangeLine, NoticeLine } from "@/lib/data-sources/catalog-sync";
import { cn } from "@/lib/utils/cn";

/**
 * Data sources: the catalog beside Simpler.Grants.gov.
 *
 * One table of counts (the source's, and the catalog's by source status),
 * what the last run did, anything that needs a person, and the notices behind
 * each number. Nothing here opens the database: every count has its list.
 */

const n = (value: number | null | undefined) => (value == null ? "–" : value.toLocaleString("en-US"));
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" }) : "never");

const STATE_WORD: Record<NonNullable<CatalogSyncHealth["lastRun"]>["state"], string> = {
  complete: "Reconciled in full",
  partial: "Synced; some statuses not settled",
  held: "Synced; status changes held",
  skipped: "Statuses not reconciled",
};

function Count({ label, source, ours, note }: { label: string; source: number | null | undefined; ours: number; note?: string }) {
  const differs = source != null && source !== ours;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_90px_90px] items-baseline gap-4 border-t border-line-row px-5 py-2.5 text-dense first:border-t-0">
      <span className="min-w-0 text-ink">{label}{note ? <span className="block text-meta text-ink-muted">{note}</span> : null}</span>
      <span className="text-right tabular text-ink-body">{source === undefined ? "" : n(source)}</span>
      <span className={cn("text-right tabular font-medium", differs ? "text-danger" : "text-ink")}>{n(ours)}</span>
    </div>
  );
}

function NoticeRow({ row, right }: { row: NoticeLine; right?: string }) {
  return (
    <li className="grid grid-cols-1 gap-0.5 border-t border-line-row px-5 py-2 text-dense first:border-t-0 sm:grid-cols-[150px_minmax(0,1fr)_minmax(0,0.9fr)] sm:gap-4">
      <span className="truncate tabular text-ink-muted">{row.number ?? row.agency ?? "No number"}</span>
      <Link href={`/opportunities/${row.id}`} className="min-w-0 truncate text-ink hover:text-teal">{row.title}</Link>
      <span className="min-w-0 truncate text-meta text-ink-muted sm:text-right">{right ?? row.detail ?? ""}</span>
    </li>
  );
}

function Fold({ title, total, note, children, shown }: { title: string; total: number; note?: string; shown: number; children: React.ReactNode }) {
  if (total === 0) return null;
  return (
    <details className="border-t border-line-row">
      <summary className="flex cursor-pointer items-center justify-between gap-4 px-5 py-3 text-dense text-ink hover:bg-canvas">
        <span className="min-w-0">{title}</span>
        <span className="tabular font-medium">{n(total)}</span>
      </summary>
      {note ? <p className="m-0 px-5 pb-2 text-meta leading-normal text-ink-muted">{note}</p> : null}
      <ul className="m-0 list-none p-0">{children}</ul>
      {total > shown ? <p className="m-0 border-t border-line-row px-5 py-2 text-meta text-ink-muted">Showing the first {n(shown)} of {n(total)}.</p> : null}
    </details>
  );
}

const changeDay = (c: ChangeLine) => new Date(c.at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" });

export function CatalogCheck({ catalog, canRun, pending, busy, onApplyHeld }: { catalog: CatalogSyncHealth | null; canRun: boolean; pending: boolean; busy: boolean; onApplyHeld: () => void }) {
  if (!catalog) {
    return (
      <section className="rounded-card border border-line bg-card px-5 py-4">
        <h2 className="m-0 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink">Catalog check · Simpler.Grants.gov</h2>
        <p className="mb-0 mt-2 text-dense leading-normal text-ink-muted">Not set up in this database yet. Once it is, this section compares the catalog with the source after every sync.</p>
      </section>
    );
  }

  const run = catalog.lastRun;
  const r = run?.report;
  const history = catalog.catalog.closed + catalog.catalog.archived + catalog.catalog.removed;
  const did = r
    ? [
        r.added ? `${n(r.added)} new` : null,
        r.opened ? `${n(r.opened)} forecast → open` : null,
        r.reappeared ? `${n(r.reappeared)} listed again` : null,
        r.deadlineChanged ? `${n(r.deadlineChanged)} deadline${r.deadlineChanged === 1 ? "" : "s"} changed` : null,
        r.closed ? `${n(r.closed)} closed` : null,
        r.archived ? `${n(r.archived)} archived` : null,
        r.removed ? `${n(r.removed)} removed` : null,
        r.unresolved ? `${n(r.unresolved)} not settled` : null,
      ].filter(Boolean)
    : [];

  return (
    <section className="rounded-card border border-line bg-card">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-5 py-3.5">
        <h2 className="m-0 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink">Catalog check · Simpler.Grants.gov</h2>
        <span className={cn("text-dense font-medium", catalog.parity === "match" ? "text-success" : catalog.parity === "mismatch" ? "text-danger" : "text-ink-muted")}>
          {catalog.parity === "match" ? "Catalog matches the source" : catalog.parity === "mismatch" ? "Catalog does not match the source" : "Not yet compared with the source"}
        </span>
      </div>

      {catalog.attention.map((a, i) => (
        <div key={i} role="status" className={cn("flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3 text-dense leading-normal", a.tone === "bad" ? "border-danger-border bg-danger-tint text-danger-dark" : "border-line-row bg-canvas text-ink")}>
          <span className="min-w-0 flex-1">{a.text}</span>
          {a.action === "apply_held" && canRun ? <Button variant="secondary" size={32} disabled={pending} onClick={onApplyHeld}>{busy ? "Applying…" : "Apply held changes"}</Button> : null}
        </div>
      ))}

      <div className="grid grid-cols-[minmax(0,1fr)_90px_90px] gap-4 border-b border-line px-5 py-2 text-label font-semibold uppercase tracking-[0.08em] text-ink-muted">
        <span>Source status</span><span className="text-right">Source</span><span className="text-right">Catalog</span>
      </div>
      <Count label="Open" source={catalog.upstream.posted} ours={catalog.catalog.posted} note={`${n(catalog.open.actionable)} can be applied to now · ${n(catalog.open.verify)} have dates to check · ${n(catalog.open.notActionable)} have no application date ahead`} />
      <Count label="Forecast" source={catalog.upstream.forecasted} ours={catalog.catalog.forecasted} />
      <Count label="Kept as history" source={undefined} ours={history} note={`${n(catalog.catalog.closed)} closed · ${n(catalog.catalog.archived)} archived · ${n(catalog.catalog.removed)} no longer listed. Kept with their assessments, watches and outreach history; left out of search unless asked for.`} />

      <div className="border-t border-line-row px-5 py-3 text-meta leading-normal text-ink-muted">
        {run ? (
          <>
            <span className="font-medium text-ink">Last run {when(run.at)}: {STATE_WORD[run.state]}.</span>{" "}
            {did.length ? `${did.join(" · ")}.` : "Nothing changed."}{" "}
            {catalog.upstream.at ? `Source counts as of ${when(catalog.upstream.at)}.` : "The source's listing has not arrived whole yet."}{" "}
            Last full reconciliation {when(catalog.lastReconciledAt)}.
            {run.errorCount > 0 ? <span className="mt-1 block text-danger">{n(run.errorCount)} error{run.errorCount === 1 ? "" : "s"}: {run.errors.slice(0, 3).join(" · ").slice(0, 300)}</span> : null}
          </>
        ) : (
          "No run has compared the catalog with the source yet. The next nightly sync does."
        )}
      </div>

      {catalog.lists.map((list) => (
        <Fold key={list.key} title={list.title} total={list.total} shown={list.rows.length} note={list.note}>
          {list.rows.map((row) => <NoticeRow key={row.id} row={row} />)}
        </Fold>
      ))}
      <Fold title={`Changes in the last ${catalog.changes.days} days`} total={catalog.changes.total} shown={catalog.changes.rows.length}>
        {catalog.changes.rows.map((c, i) => <NoticeRow key={`${c.id}-${i}`} row={c} right={`${c.what} · ${changeDay(c)}`} />)}
      </Fold>
    </section>
  );
}
