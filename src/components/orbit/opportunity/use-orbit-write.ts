"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useOrbitToast } from "@/components/orbit/orbit-toast";
import { useSubmitTransition } from "@/lib/hooks/use-submit-transition";

export type WriteResult = { ok: true } | { ok: false; error: string; fixtures?: true };

/** What to say once a write has gone through, and the way back if there is one. */
export type Said = { message: string; undo?: () => void };

/**
 * One write from an Orbit screen: run the action, say what happened in a
 * toast (with Undo where there is a way back), then ask the server for the
 * page again so every part of it shows the record as it now stands.
 *
 * A refusal is shown as it came. In fixtures mode every action refuses, and
 * that refusal is information, not a failure, so it is not styled as one.
 * A second click while one write is in flight is dropped (`useSubmitTransition`).
 */
export function useOrbitWrite(): { pending: boolean; write: <R extends WriteResult>(call: () => Promise<R>, done: (result: Extract<R, { ok: true }>) => Said | null) => void } {
  const [pending, start] = useSubmitTransition();
  const toast = useOrbitToast();
  const router = useRouter();

  const write = useCallback(
    <R extends WriteResult>(call: () => Promise<R>, done: (result: Extract<R, { ok: true }>) => Said | null) => {
      start(async () => {
        let result: R;
        try {
          result = await call();
        } catch {
          toast({ message: "That did not go through. Nothing was changed. Try again.", tone: "error" });
          return;
        }
        if (!result.ok) {
          toast({ message: result.error, tone: result.fixtures ? "default" : "error" });
          return;
        }
        const said = done(result as Extract<R, { ok: true }>);
        if (said) toast({ message: said.message, action: said.undo ? { label: "Undo", onClick: said.undo } : undefined });
        router.refresh();
      });
    },
    [start, toast, router],
  );

  return { pending, write };
}
