"use client";
import { useFormState, useFormStatus } from "react-dom";
import { resolveScience } from "@/app/actions/fit-science";
import type { DirectEvidence } from "@/lib/fit/v3/display";
function Submit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="rounded-md bg-teal px-4 py-2 font-medium text-white">
      {pending ? "Saving…" : "Save scientific decision"}
    </button>
  );
}
export function ScienceDecision({
  investigator,
  opportunity,
  token,
  reviews: r,
}: {
  investigator: string;
  opportunity: string;
  token: string;
  reviews: DirectEvidence["reviews"];
}) {
  const [message, action] = useFormState(resolveScience, "");
  if (!r || !["Needs review", "Resolved"].includes(r.state)) return null;
  return (
    <details className="my-3 text-dense">
      <summary className="cursor-pointer font-medium text-teal">Resolve scientific disagreement</summary>
      <form action={action} className="mt-3 max-w-2xl space-y-3">
        <input type="hidden" name="investigator" value={investigator} />
        <input type="hidden" name="opportunity" value={opportunity} />
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="version" value={r.version} />
        <p>
          Read the three assessments below. Choosing Exploratory or Poor keeps this pair out of outreach.
          Choosing Strong or Moderate still requires eligibility clearance.
        </p>
        <label className="block">
          Final scientific rating
          <select
            className="mt-1 block rounded-md border border-line bg-card p-2"
            name="grade"
            required
            defaultValue=""
          >
            <option value="">Select a reviewed rating</option>
            {[...new Set([r.direct, r.structured, r.challenge])].map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        <label className="block">
          Evidence that resolves the disagreement
          <textarea
            className="mt-1 block w-full rounded-md border border-line bg-card p-2"
            name="reason"
            required
            minLength={12}
            maxLength={1200}
          />
        </label>
        <label className="block">
          <input type="checkbox" name="confirm" required /> Apply this decision to this assessment for all
          teams. All three original opinions remain available.
        </label>
        <Submit />
        <p role="status">{message}</p>
      </form>
    </details>
  );
}
