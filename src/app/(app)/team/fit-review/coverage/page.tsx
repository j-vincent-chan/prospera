import Link from "next/link";
import { redirect } from "next/navigation";
import { gateReviewPage } from "@/lib/fit/review/guard";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";
import { categories, coverageRows, explanation } from "@/lib/fit/v3/coverage";
import { readBudget } from "@/lib/fit/v3/budget";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
export const dynamic = "force-dynamic";
const path = "/team/fit-review/coverage";
const size = 30;
const link = "text-teal hover:underline font-medium";
export default async function CoveragePage({
  searchParams: p,
}: {
  searchParams: Record<string, string | undefined>;
}) {
  const gate = await gateReviewPage(createClient());
  if (!gate.ok) redirect(gate.redirect);
  const db = createServiceRoleClient();
  if (!db) throw Error("Coverage service unavailable");
  const [all, budget] = await Promise.all([coverageRows(db), readBudget(db)]);
  const open = all.filter((x) => x.availability === "open" && x.coverage !== "Duplicate");
  const group = ["Open", "All", ...categories].find((g) => g === p.group) ?? "Open";
  const term = typeof p.q === "string" ? p.q.trim().slice(0, 120) : "";
  const list = (g: string) => (g === "All" ? all : g === "Open" ? open : all.filter((r) => r.coverage === g));
  const rows = list(group)
    .filter((r) =>
      [r.agency_code, r.opportunity_number, r.title, r.window_reason, explanation(r)]
        .join(" ")
        .toLowerCase()
        .includes(term.toLowerCase()),
    )
    .sort(
      (a, b) =>
        (a.current_due ?? "9999").localeCompare(b.current_due ?? "9999") || a.title.localeCompare(b.title),
    );
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(p.page)) || 1));
  const url = (g: string, n = 1) => ({ pathname: path, query: { group: g, q: term, page: n } });
  return (
    <main className="mx-auto max-w-6xl space-y-5 px-5 py-7 text-ink">
      <nav className="flex gap-5 text-dense">
        <Link href="/review" className={link}>
          ← Discover
        </Link>
        <Link className={link} href="/team/fit-review/eligibility">
          Scientific review and eligibility
        </Link>
      </nav>
      <div>
        <p className="text-dense text-ink-muted">Federal catalog · {isoToday()} Pacific</p>
        <h1 className="text-2xl font-semibold">Fit-v3 coverage</h1>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Open opportunities", open.length],
          [
            "Direct ratings complete",
            open.filter((x) => x.shortlist > 0 && x.assessed === x.shortlist).length,
          ],
          ["Missing evidence", list("Missing evidence").length],
          ["Check dates", list("Check dates").length],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-line bg-card p-4">
            <div className="text-2xl font-semibold">{value}</div>
            <div className="text-dense text-ink-muted">{label}</div>
          </div>
        ))}
      </div>
      <p className="text-dense text-ink-muted">
        Open includes rolling calls and counts each opportunity once. All includes duplicate copies. Uncertain deadlines stay out of recommendations.{" "}
        {budget
          ? "Monthly matching cost including reservations is $" +
            ((budget.spent + budget.held) / 1000000).toFixed(2) +
            " of $200."
          : "Budget unavailable."}
      </p>
      <nav aria-label="Filter records" className="flex flex-wrap gap-2">
        {["Open", ...categories, "All"].map((g) => (
          <Link
            key={g}
            href={url(g)}
            aria-current={group === g ? "page" : undefined}
            className={
              "rounded-full border border-line px-3 py-1 text-dense " +
              (group === g ? "bg-teal text-white" : "bg-card hover:underline")
            }
          >
            {g} · {list(g).length}
          </Link>
        ))}
      </nav>
      <form className="flex gap-3" action={path}>
        <input name="group" type="hidden" value={group} />
        <input
          name="q"
          key={term}
          aria-label="Search funding records"
          defaultValue={term}
          placeholder="Search title, number, agency or reason"
          className="w-full max-w-md rounded-md border border-line bg-card px-3 py-2 text-dense"
        />
        <button className={link}>Search</button>
        {term && (
          <Link href={{ pathname: path, query: { group } }} className={link}>
            Clear
          </Link>
        )}
      </form>
      <div className="overflow-x-auto rounded-lg border border-line bg-card">
        <table className="w-full text-left text-dense">
          <thead>
            <tr>
              {["Opportunity", "Next application", "Coverage", "Pairs assessed"].map((h) => (
                <th className="p-3" key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice((page - 1) * size, page * size).map((r) => (
              <tr key={r.id} className="border-t border-line align-top">
                <td className="p-3">
                  <Link href={"/opportunities/" + r.id} className={link}>
                    {r.opportunity_number || "View notice"}
                  </Link>{" "}
                  · {r.agency_code}
                  <div>{r.title}</div>
                </td>
                <td className="p-3">
                  {r.current_due ?? (r.window_reason === "Rolling applications" ? "Rolling" : "—")}
                </td>
                <td className="p-3">
                  <strong>{r.coverage}</strong>
                  <p className="text-ink-muted">{explanation(r)}</p>
                </td>
                <td className="p-3">
                  {r.assessed ? (
                    <Link
                      className={link}
                      href={{
                        pathname: "/team/fit-review/eligibility",
                        query: { opportunity: r.id, grade: "All", route: "All" },
                      }}
                    >
                      {r.assessed} / {r.shortlist}
                    </Link>
                  ) : (
                    "0"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <nav className="flex gap-5 text-dense">
        {page > 1 && (
          <Link className={link} href={url(group, page - 1)}>
            Previous
          </Link>
        )}
        {rows.length} records · Page {page} of {pages}
        {page < pages && (
          <Link className={link} href={url(group, page + 1)}>
            Next
          </Link>
        )}
      </nav>
    </main>
  );
}
