"use client";

import { useState } from "react";
import { requestInvitationSignInLinkAction } from "@/app/actions/team-actions";
import { primary, prose, strong, textLink } from "@/components/entry/styles";
import { useSubmitTransition } from "@/lib/hooks/use-submit-transition";
import { cn } from "@/lib/utils/cn";

/**
 * Signed-out invitation landing: one button that emails a one-time sign-in
 * link. Supabase creates the account for new people on the way in. Drawn in
 * the dark entry frame (`components/entry`), the only place it is used.
 */
export function InviteSignInClient({ token, email, teamName }: { token: string; email: string; teamName: string }) {
  const [pending, startTransition] = useSubmitTransition();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const request = () =>
    startTransition(async () => {
      setError(null);
      const result = await requestInvitationSignInLinkAction({ token });
      if (!result.ok) return setError(result.error);
      setSent(true);
    });

  if (sent) {
    return (
      <div role="status" className="rounded-[9px] border border-orbit-mint/30 bg-orbit-mint/10 px-4 py-3.5 text-[15px] leading-[1.55] text-orbit-text">
        <span className="font-semibold text-orbit-mint [overflow-wrap:anywhere]">Check {email}.</span> The sign-in link works once and expires in an hour; you&apos;ll choose a password, then land in {teamName}.{" "}
        <button type="button" onClick={request} disabled={pending} className={cn(textLink, "disabled:cursor-not-allowed disabled:opacity-45")}>
          {pending ? "Sending…" : "Send again"}
        </button>
        {error ? (
          <p role="alert" className="mt-2 text-[14px] leading-normal text-orbit-red">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className={prose}>
        Continue as <span className={strong}>{email}</span>. We&apos;ll email you a one-time sign-in link; new accounts choose a password right after.
      </p>
      <button type="button" onClick={request} disabled={pending} className={primary}>
        {pending ? "Sending…" : "Email me a sign-in link"}
      </button>
      {error ? (
        <p role="alert" className="text-[14px] leading-normal text-orbit-red">
          {error}
        </p>
      ) : null}
    </div>
  );
}
