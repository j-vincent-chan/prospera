"use client";
import { useFormState, useFormStatus } from "react-dom";
import { decideEligibility } from "@/app/actions/fit-eligibility";
import { statuses } from "@/lib/fit/v3/eligibility";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="rounded-md bg-teal px-4 py-2 font-medium text-white">
      {pending ? "Saving…" : "Save eligibility decision"}
    </button>
  );
}
export function EligibilityDecision({
  investigator,
  opportunity,
  token,
  version,
  career,
}: {
  investigator: string;
  opportunity: string;
  token: string;
  version: number;
  career: boolean;
}) {
  const [message, action] = useFormState(decideEligibility, "");
  const field = "mt-1 block w-full rounded-md border border-line bg-card p-2";
  return (
    <details className="mb-4 text-dense">
      <summary className="cursor-pointer font-medium text-teal">Record a strategist decision</summary>
      <form action={action} className="mt-3 max-w-2xl space-y-3">
        <input type="hidden" name="investigator" value={investigator} />
        <input type="hidden" name="opportunity" value={opportunity} />
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="version" value={version} />
        <label className="block">
          Eligibility
          <select className={field} name="status" required defaultValue="">
            <option value="">Choose a status</option>
            {statuses.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label className="block">
          Sponsor requirement and evidence for this decision
          <textarea
            className={field}
            name="reason"
            required
            minLength={12}
            maxLength={1200}
            placeholder="Cite a source or describe the verification. Omit sensitive personal information."
          />
        </label>
        {career && (
          <label className="block">
            Optional Parent K exception · document the career stage and why outreach is timely now. Requires
            confirmed eligibility.
            <textarea className={field} name="career_timing" maxLength={600} />
          </label>
        )}
        <label className="block">
          <input name="confirm" type="checkbox" required /> Apply this decision to the current assessment for
          all teams. Earlier decisions will remain on record.
        </label>
        <Submit />
        <p role="status">{message}</p>
      </form>
    </details>
  );
}
