"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { changeMorningAction, undoMorningAction } from "@/app/actions/orbit-morning-actions";
import { saveNotice, takeBack, type Answer } from "@/components/orbit/morning/save";
import { holdUnsaved } from "@/components/orbit/morning/unsaved";
import { useOrbitWrite, type Said } from "@/components/orbit/opportunity/use-orbit-write";
import { draftError, EMPTY_DRAFT, isDirty, planOf, type MorningDraft } from "@/lib/orbit/morning/draft";
import type { MorningNotice } from "@/lib/orbit/morning/model";

/** One change made on this visit, and the way back. */
export type Change = { id: number; undo: () => Promise<Answer & { message?: string }>; line: string | null };
export type OpenAt = "reply" | "remind" | "note";

export const without = <T,>(map: Readonly<Record<string, T>>, key: string): Record<string, T> => {
  const next = { ...map };
  delete next[key];
  return next;
};
export const toggled = (set: ReadonlySet<string>, key: string, on = !set.has(key)): Set<string> => {
  const next = new Set(set);
  if (on) next.add(key);
  else next.delete(key);
  return next;
};

/** Asks before the page is left while something typed is not saved. */
export function useLeaveGuard(unsaved: boolean): void {
  useEffect(() => {
    if (!unsaved) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    const release = holdUnsaved();
    window.addEventListener("beforeunload", stay);
    return () => {
      release();
      window.removeEventListener("beforeunload", stay);
    };
  }, [unsaved]);
}

type Options = {
  root: RefObject<HTMLElement>;
  /** What the server sent. When it changes, focus that was lost with a control goes to the next one. */
  page: unknown;
  today: string;
  /** Selectors for a notice's own controls, for when the one that opened its editor is gone. */
  controls: (noticeId: string) => string[];
  /** A change was taken back. */
  onUndone?: (change: Change) => void;
};

/**
 * The editors open on a page, what is typed in them, and Undo for what was
 * saved on this visit. The morning brief and Activity open the same editor on
 * the same records, so both take all of this from here.
 */
export function useMorningEdits({ root, page, today, controls, onUndone }: Options) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, MorningDraft>>>({});
  const [asking, setAsking] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [changes, setChanges] = useState<readonly Change[]>([]);
  const [flash, setFlash] = useState<string | null>(null);
  const after = useRef<(() => void) | null>(null);
  /** Where focus goes if the control just used is gone once the page is read again. */
  const next = useRef<string[]>([]);
  const opener = useRef<Record<string, string>>({});
  const count = useRef(0);
  const { pending, write } = useOrbitWrite();

  const first = (selectors: readonly string[]) => selectors.map((s) => root.current?.querySelector<HTMLElement>(s)).find(Boolean) ?? null;

  // What has to wait until the next draw: scrolling to what opened, and moving focus into it or back to what opened it.
  useEffect(() => {
    const run = after.current;
    after.current = null;
    run?.();
  });
  useEffect(() => {
    if (!next.current.length || (document.activeElement && document.activeElement !== document.body)) return;
    first(next.current)?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the page is read again
  }, [page]);
  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(null), 1700);
    return () => window.clearTimeout(t);
  }, [flash]);

  const go = (selectors: string[], opts: { focus?: boolean; block?: ScrollLogicalPosition } = {}) => {
    after.current = () => {
      const el = first(selectors);
      if (!el) return;
      const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView?.({ block: opts.block ?? "nearest", behavior: still ? "auto" : "smooth" });
      if (opts.focus) el.focus({ preventScroll: true });
    };
  };
  /** Focus stays with these if the page changes under the control just used. */
  const stayWith = (selectors: string[]) => void (next.current = selectors);

  const undo = (change: Change) =>
    write(
      async () => {
        const r = await change.undo();
        // A refusal means the record has moved on, so there is no longer a way back.
        if (!r.ok && !r.fixtures) setChanges((all) => all.filter((c) => c.id !== change.id));
        return r;
      },
      (r) => {
        setChanges((all) => all.filter((c) => c.id !== change.id));
        onUndone?.(change);
        return { message: r.message ?? "Undone. Anything you have open was left as it is." };
      },
    );
  /** Notes a change, and gives what the toast says with its Undo. */
  const made = (message: string, back: Change["undo"] | null, line: string | null = null): Said => {
    if (!back) return { message };
    const change: Change = { id: ++count.current, undo: back, line };
    setChanges((all) => [...all, change]);
    return { message, undo: () => undo(change) };
  };

  const openEditor = (n: MorningNotice, at: OpenAt, from: string) => {
    opener.current[n.id] = from;
    if (!drafts[n.id]) setDrafts((all) => ({ ...all, [n.id]: EMPTY_DRAFT }));
    const ed = `[data-ed="${n.id}"]`;
    go(at === "remind" ? [`${ed} [data-remind]`, `${ed} textarea`] : at === "reply" ? [`${ed} input:checked`, `${ed} textarea`] : [`${ed} textarea`], { focus: true });
  };
  const closeEditor = (id: string) => {
    setDrafts((all) => without(all, id));
    setErrors((all) => without(all, id));
    setAsking((set) => toggled(set, id, false));
    stayWith(controls(id));
    go([...(opener.current[id] ? [`[data-k="${opener.current[id]}"]`] : []), ...controls(id)], { focus: true });
  };
  const change = (id: string, part: Partial<MorningDraft>) => {
    setDrafts((all) => ({ ...all, [id]: { ...(all[id] ?? EMPTY_DRAFT), ...part } }));
    setErrors((all) => without(all, id));
  };
  const cancel = (n: MorningNotice) => {
    if (!isDirty(n, drafts[n.id], today)) return closeEditor(n.id);
    setAsking((set) => toggled(set, n.id, true));
    go([`[data-ed="${n.id}"] [data-keep]`], { focus: true });
  };
  const keep = (id: string) => {
    setAsking((set) => toggled(set, id, false));
    go([`[data-ed="${id}"] textarea`], { focus: true });
  };
  const save = (n: MorningNotice) => {
    const draft = drafts[n.id] ?? EMPTY_DRAFT;
    const problem = draftError(n, draft, today);
    if (problem) return setErrors((all) => ({ ...all, [n.id]: problem }));
    const plan = planOf(n, draft, today);
    if (!plan.said.length) return closeEditor(n.id);
    write(
      async (): Promise<Answer & { result?: Awaited<ReturnType<typeof saveNotice>> }> => {
        const result = await saveNotice(n, plan);
        // Nothing was saved and fixtures mode says why: that is information, in the usual place.
        if (result.failed?.fixtures) return { ok: false, error: result.failed.error, fixtures: true };
        return { ok: true, result };
      },
      ({ result }) => {
        const { undo: steps, added, typed, failed } = result!;
        const back = steps.length ? () => takeBack(steps) : null;
        if (failed) {
          // What did go through is no longer typed here; the rest stays, with the reason.
          setDrafts((all) => {
            const d = all[n.id];
            return d ? { ...all, [n.id]: { ...d, added: d.added.filter((a) => !added.includes(a.key)), add: typed ? "" : d.add } } : all;
          });
          setErrors((all) => ({ ...all, [n.id]: steps.length ? `Part of this was saved. The rest was not: ${failed.error}` : failed.error }));
          return back ? made(`${n.title}: part of this was saved.`, back) : null;
        }
        closeEditor(n.id);
        setFlash(n.id);
        return made(`${n.title}: ${plan.said.join(". ")}.`, back);
      },
    );
  };

  /** Checks one saved action off, or opens it again. */
  const toggleAction = (id: string, done: boolean) =>
    write(
      () => changeMorningAction({ do: done ? "check" : "reopen", id }),
      (r) => made(done ? "Action done." : "Action reopened.", () => undoMorningAction(r.change)),
    );

  /** Everything the editor needs for one notice, but for which button is the page's primary one. */
  const editorProps = (n: MorningNotice) => ({
    notice: n,
    draft: drafts[n.id]!,
    today,
    dirty: isDirty(n, drafts[n.id], today),
    pending,
    error: errors[n.id] ?? null,
    asking: asking.has(n.id),
    onChange: (part: Partial<MorningDraft>) => change(n.id, part),
    onSave: () => save(n),
    onCancel: () => cancel(n),
    onKeep: () => keep(n.id),
    onDiscard: () => closeEditor(n.id),
  });

  return { drafts, setDrafts, changes, flash, pending, write, go, stayWith, undo, made, openEditor, toggleAction, editorProps };
}
