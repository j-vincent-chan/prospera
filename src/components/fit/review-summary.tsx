import type { DirectEvidence } from "@/lib/fit/v3/display";

export function ReviewSummary({ value }: { value: DirectEvidence }) {
  const r = value.reviews;
  if (!r || r.state === "Direct only") return null;
  return (
    <section className="my-3 space-y-2 rounded-card border border-line bg-card p-4 text-dense">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Scientific review</h3>
        <span className={r.state === "Needs review" ? "font-medium text-amber-800" : "font-medium text-teal"}>
          {r.state}
        </span>
      </div>
      <dl className="grid gap-2 sm:grid-cols-3">
        {(
          [
            ["Direct rating", r.direct],
            ["Evidence review", r.structured],
            ["Second opinion", r.challenge],
          ] as const
        ).map(([title, grade]) => (
          <div className="rounded-md bg-teal-tint px-3 py-2" key={title}>
            <dt className="text-meta text-ink-muted">{title}</dt>
            <dd className="font-semibold">{grade ?? "Pending"}</dd>
          </div>
        ))}
      </dl>
      {r.state === "Pending" && <p>Outreach waits for both additional reviews.</p>}
      {r.state === "Needs review" && (
        <p>
          Outreach is on hold. At least one reviewer rated this pair Exploratory or Poor. The original grade
          remains visible until a strategist decides.
        </p>
      )}
      {r.state === "Reviewed" && (
        <p>
          {r.direct === r.structured && r.structured === r.challenge
            ? "All three assessments agree."
            : "The majority rating is " + value.answer.grade + "."}{" "}
          The displayed rationale comes from the{" "}
          {r.selected === "challenge"
            ? "second opinion"
            : r.selected === "structured"
              ? "evidence review"
              : "direct rating"}
          .
        </p>
      )}
      {r.decision && (
        <p>
          <b>
            Strategist decision · {r.decision.grade} · {r.decision.at.slice(0, 10)}
          </b>{" "}
          · {r.decision.reason}
        </p>
      )}
    </section>
  );
}
