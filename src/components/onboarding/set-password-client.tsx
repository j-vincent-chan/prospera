"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { setInitialPasswordAction } from "@/app/actions/settings-actions";
import { field, label, primary } from "@/components/entry/styles";
import { useSubmitTransition } from "@/lib/hooks/use-submit-transition";
import { cn } from "@/lib/utils/cn";

const note = "text-[13px] leading-normal";
const wrong = "border-orbit-red";

/** The first-password form. Drawn in the dark entry frame (`components/entry`), the only place it is used. */
export function SetPasswordClient({ next }: { next: string }) {
  const router = useRouter();
  const passwordId = useId();
  const confirmId = useId();
  const [pending, startTransition] = useSubmitTransition();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mismatch = confirm.length > 0 && confirm !== password;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mismatch) return;
    startTransition(async () => {
      setError(null);
      const result = await setInitialPasswordAction({ password });
      if (!result.ok) return setError(result.error);
      router.replace(next);
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={passwordId} className={label}>
          Password
        </label>
        <input
          id={passwordId}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoFocus
          aria-invalid={error ? true : undefined}
          aria-describedby={`${passwordId}-note`}
          className={cn(field, error && wrong)}
        />
        <p id={`${passwordId}-note`} role={error ? "alert" : undefined} className={cn(note, error ? "text-orbit-red" : "text-orbit-muted")}>
          {error ?? "At least 10 characters."}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={confirmId} className={label}>
          Confirm password
        </label>
        <input
          id={confirmId}
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          aria-invalid={mismatch ? true : undefined}
          aria-describedby={mismatch ? `${confirmId}-note` : undefined}
          className={cn(field, mismatch && wrong)}
        />
        {mismatch ? (
          <p id={`${confirmId}-note`} className={cn(note, "text-orbit-red")}>
            Passwords don&apos;t match.
          </p>
        ) : null}
      </div>
      <button type="submit" disabled={pending || password.length < 10 || mismatch} className={cn(primary, "mt-1")}>
        {pending ? "Saving…" : "Set password and continue"}
      </button>
    </form>
  );
}
