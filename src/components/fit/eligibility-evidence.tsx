import type { DirectEvidence } from "@/lib/fit/v3/display";

const routes = {
  Pass: "Cleared eligibility screening",
  "Parent only": "Parent list only",
  Review: "Review before outreach",
  Hold: "Hold outreach",
  Suppress: "Exclude from outreach",
};
export function EligibilityEvidence({ value: v }: { value: DirectEvidence }) {
  const s = v.screening;
  return (
    <section className="my-3 space-y-2 rounded-card border border-line bg-card p-4 text-dense leading-relaxed text-ink">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">Eligibility · {v.status ?? "Assessment pending"}</h3>
        {v.parent && (
          <span className="rounded-full bg-teal-tint px-2 text-meta text-teal">Parent announcement</span>
        )}
        {v.route && <span className="font-medium text-ink-muted">{routes[v.route]}</span>}
      </div>
      {v.parent && v.route !== "Pass" && (
        <p>
          Parent announcements stay off the default list unless a timely Parent K award has confirmed
          eligibility.
        </p>
      )}
      {v.review && (
        <div className="border-l-2 border-teal pl-3">
          <b>Strategist decision · {v.review.at.slice(0, 10)}</b>
          <p>{v.review.reason}</p>
          {v.review.career_timing && <p>{v.review.career_timing}</p>}
        </div>
      )}
      {s ? (
        <>
          <p className="text-meta text-ink-muted">
            {s.model} · {s.source} · {s.at.slice(0, 10)} · {s.status}
          </p>
          {s.career_timing && <p>{s.career_timing}</p>}
          {s.checks.map((c, i) => (
            <div key={i} className="space-y-1 border-t border-line pt-3">
              <p className="font-semibold">{c.requirement}</p>
              <blockquote className="border-l-2 border-teal pl-3 text-ink-muted">“{c.quote}”</blockquote>
              <p>{c.evidence}</p>
              {c.record_ids.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-teal">
                    Cited records ({c.record_ids.length})
                  </summary>
                  <ul>
                    {c.record_ids.map((id) => (
                      <li key={id} className="my-1 break-words">
                        <b>{id}</b> · {s.citations[id]}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {!/^none\.?$/i.test(c.gap) && (
                <p>
                  <b>Gap</b> · {c.gap}
                </p>
              )}
              {!/^none\.?$/i.test(c.next_step) && (
                <p>
                  <b>Next step</b> · {c.next_step}
                </p>
              )}
            </div>
          ))}
        </>
      ) : (
        <p>
          Only the original assessment is available. Its eligibility finding was “{v.answer.eligibility}”.
          Review the sponsor criteria and investigator records before relying on it.
        </p>
      )}
    </section>
  );
}
