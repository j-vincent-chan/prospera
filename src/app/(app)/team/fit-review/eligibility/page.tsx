import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { z } from "zod";
import { gateReviewPage } from "@/lib/fit/review/guard";
import { createClient } from "@/lib/supabase/server";
import { statuses } from "@/lib/fit/v3/eligibility";
import { directEvidence } from "@/lib/fit/v3/display";
import { ReviewSummary } from "@/components/fit/review-summary";
import { EligibilityEvidence } from "@/components/fit/eligibility-evidence";
import { grades } from "@/lib/fit/v3/review";

export const dynamic = "force-dynamic";
const path = "/team/fit-review/eligibility";
const size = 20;
const select = "mt-1 block w-full rounded-md border border-line bg-card px-3 py-2 text-dense text-ink";
const link = "text-teal hover:underline";
export default async function EligibilityPage({
  searchParams: p,
}: {
  searchParams: Record<string, string | undefined>;
}) {
  const db = createClient();
  const gate = await gateReviewPage(db);
  if (!gate.ok) redirect(gate.redirect);
  const page = z.coerce.number().int().min(1).max(100000).catch(1).parse(p.page);
  const scope = z.enum(["All", "Parent", "Targeted"]).catch("All").parse(p.scope);
  const states = ["All", "Reviewed", "Needs review", "Pending", "Resolved", "Direct only"] as const;
  const science = z.enum(states).catch("All").parse(p.science);
  const grade = z
    .enum([...grades, "All"])
    .catch(p.investigator || p.opportunity || science !== "All" ? "All" : "Strong")
    .parse(p.grade);
  const status = z
    .enum([...statuses, "Pending", "All"])
    .catch("All")
    .parse(p.status);
  const route = z
    .enum(["All", "Pass", "Review", "Hold", "Suppress", "Parent only"])
    .catch("All")
    .parse(p.route);
  const { investigator, opportunity } = p;
  if ([investigator, opportunity].some((x) => x !== undefined && !z.uuid().safeParse(x).success)) notFound();
  const query = { scope, grade, status, route, science, investigator, opportunity };
  let q = db
    .from("fit_v3_ranked")
    .select(
      "investigator_id,opportunity_id,components,investigators!inner(full_name),funding_opportunities!inner(title,opportunity_number)",
      { count: "exact" },
    )
    .is("investigators.archived_at", null);
  if (science !== "All") q = q.eq("review_state", science);
  if (scope !== "All") q = q.eq("is_parent", scope === "Parent");
  if (grade !== "All") q = q.eq("tier", grade.toLowerCase());
  if (status === "Pending") q = q.is("eligibility_status", null);
  else if (status !== "All") q = q.eq("eligibility_status", status);
  if (route !== "All") q = q.eq("outreach_status", route);
  if (investigator) q = q.eq("investigator_id", investigator);
  if (opportunity) q = q.eq("opportunity_id", opportunity);
  const { data, count, error } = await q
    .order("score", { ascending: false })
    .order("eligibility_priority")
    .order("opportunity_id")
    .order("investigator_id")
    .range((page - 1) * size, page * size - 1);
  const rows = (data ?? []) as unknown as {
    investigator_id: string;
    opportunity_id: string;
    components: unknown;
    investigators: { full_name: string };
    funding_opportunities: { title: string; opportunity_number: string };
  }[];
  const nav = (n: number) => ({ pathname: path, query: { ...query, page: n } });
  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 text-ink">
      <Link href="/review" className={link}>
        ← Discover
      </Link>
      <h1 className="text-2xl font-semibold">Parent announcements &amp; eligibility</h1>
      <p className="max-w-3xl text-dense leading-relaxed text-ink-muted">
        Strong matches come before Moderate matches. Within each rating, Confirmed comes first, followed by
        Likely eligible. Other eligibility findings stay out of default recommendations. For Strong and
        Moderate matches, the majority grade applies when all three ratings support outreach. Any Exploratory
        or Poor rating sends the pair for review. Parent announcements, fellowships and
        training grants included, are separate. Career development (K) awards are matched on eligibility. Check
        the deadline before outreach.
      </p>
      <nav className="flex flex-wrap gap-4 text-dense font-medium">
        <Link href="/team/fit-review/coverage" className={link}>Fit-v3 coverage</Link>
        <Link
          className={link}
          href={{
            pathname: path,
            query: { science: "Needs review", grade: "All", investigator, opportunity },
          }}
        >
          Scientific disagreements
        </Link>
        <Link
          className={link}
          href={{
            pathname: path,
            query: { science: "Reviewed", grade: "All", route: "Pass", investigator, opportunity },
          }}
        >
          Reviewed recommendations
        </Link>
        <Link
          className={link}
          href={{ pathname: path, query: { grade, scope: "Parent", investigator, opportunity } }}
        >
          Parent announcements
        </Link>
        <Link
          className={link}
          href={{
            pathname: path,
            query: { grade, status: "Verification needed", investigator, opportunity },
          }}
        >
          Verification needed
        </Link>
        <Link
          className={link}
          href={{ pathname: path, query: { grade, route: "Hold", investigator, opportunity } }}
        >
          On hold
        </Link>
        <Link className={link} href={path}>
          Reset filters
        </Link>
      </nav>
      {(investigator || opportunity) && (
        <p className="text-dense">
          Filtered to{" "}
          {investigator
            ? (rows[0]?.investigators.full_name ?? "one investigator")
            : (rows[0]?.funding_opportunities.opportunity_number ?? "one opportunity")}{" "}
          ·{" "}
          <Link className={link} href={{ pathname: path, query: { scope, grade, status, route } }}>
            Clear selection
          </Link>
        </p>
      )}
      <form className="grid items-end gap-3 rounded-card border border-line bg-card p-4 text-meta sm:grid-cols-2 lg:grid-cols-3">
        {investigator && <input type="hidden" name="investigator" value={investigator} />}
        {opportunity && <input type="hidden" name="opportunity" value={opportunity} />}
        <label>
          Announcement
          <select className={select} defaultValue={scope} name="scope">
            {["All", "Targeted", "Parent"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Scientific fit
          <select className={select} defaultValue={grade} name="grade">
            {["All", ...grades].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Scientific review
          <select className={select} defaultValue={science} name="science">
            {states.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Eligibility
          <select className={select} defaultValue={status} name="status">
            {["All", ...statuses, "Pending"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Outreach screening
          <select className={select} defaultValue={route} name="route">
            {["All", "Pass", "Review", "Hold", "Suppress", "Parent only"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <button className="rounded-md bg-teal px-4 py-2 text-dense font-medium text-white">
          Apply filters
        </button>
      </form>
      {error ? (
        <p role="alert">Could not load the assessments. Please try again.</p>
      ) : (
        <>
          <div className="flex gap-4 text-dense">
            <b>
              {count} {count === 1 ? "pair" : "pairs"}
            </b>
            {page > 1 && (
              <Link className={link} href={nav(page - 1)}>
                ← Previous
              </Link>
            )}
            {(count ?? 0) > page * size && (
              <Link className={link} href={nav(page + 1)}>
                Next →
              </Link>
            )}
          </div>
          {rows.map((r) => {
            const v = directEvidence(r)!;
            return (
              <article
                className="space-y-2 rounded-card border border-line bg-card p-5"
                key={r.investigator_id + r.opportunity_id}
              >
                <p className="text-meta font-medium text-ink-muted">
                  {v.answer.grade} scientific fit · {r.funding_opportunities.opportunity_number} ·{" "}
                  {v.parent ? "Parent" : "Targeted"}
                </p>
                <h2 className="font-semibold">
                  {r.investigators.full_name} ·{" "}
                  <Link className={link} href={"/opportunities/" + r.opportunity_id}>
                    {r.funding_opportunities.title}
                  </Link>
                </h2>
                <ReviewSummary value={v} />
                <p className="text-dense text-ink-muted">{v.answer.reason}</p>
                <details>
                  <summary className="cursor-pointer text-dense font-medium">
                    {v.status ?? "Assessment pending"} · {v.route} · Show evidence
                  </summary>
                  <EligibilityEvidence value={v} />
                </details>
                <Link
                  className={link + " text-dense"}
                  href={{
                    pathname: "/team/fit-review/v3",
                    query: { investigator: r.investigator_id, opportunity: r.opportunity_id },
                  }}
                >
                  Review this pair →
                </Link>
              </article>
            );
          })}
        </>
      )}
    </div>
  );
}
