"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useOrbitSurface } from "@/components/orbit/orbit-surface";
import { cn } from "@/lib/utils/cn";

/**
 * Orbit's toast: one line at the top of the screen saying what just happened,
 * with an Undo when there is something to undo. The classic `Toast` cannot be
 * used here because it renders into `document.body` in the classic look; this
 * one's root carries Orbit's attribute and fonts (`useOrbitSurface`).
 *
 * A failure is announced at once (`role="alert"`) and starts with a mark, so
 * color is not the only thing that sets it apart.
 */
export type OrbitToastSpec = {
  message: ReactNode;
  tone?: "default" | "error";
  /** The way back. A destructive or bulk action supplies `label: "Undo"`. */
  action?: { label: string; onClick: () => void };
  /** Milliseconds on screen. Six seconds unless told otherwise, as on the classic screens. */
  duration?: number;
};

type ActiveToast = OrbitToastSpec & { id: number };

const ToastContext = createContext<((toast: OrbitToastSpec) => void) | null>(null);

/** Raise a toast. Throws outside the Orbit layout, which mounts the provider. */
export function useOrbitToast() {
  const show = useContext(ToastContext);
  if (!show) throw new Error("useOrbitToast must be used inside the Orbit layout.");
  return show;
}

export function OrbitToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ActiveToast[]>([]);
  const nextId = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback(
    (spec: OrbitToastSpec) => {
      const id = nextId.current++;
      setToasts((current) => [...current, { ...spec, id }]);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), spec.duration ?? 6000),
      );
    },
    [dismiss],
  );

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach(clearTimeout);
      pending.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <Viewport toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  );
}

function Viewport({ toasts, onDismiss }: { toasts: ActiveToast[]; onDismiss: (id: number) => void }) {
  const surface = useOrbitSurface();
  // A toast is only ever raised after mount, by an interaction, so there is no server render to match.
  // The strip spans the screen and centers its toasts. Centering the strip itself with `left: 50%` would cap a
  // toast at half the screen, which on a phone wraps a sentence into a column.
  if (toasts.length === 0 || typeof document === "undefined") return null;

  return createPortal(
    <div data-interface={surface["data-interface"]} className={cn(surface.className, "pointer-events-none fixed inset-x-0 top-2 z-[70] flex flex-col items-center gap-2 px-[3vw]")}>
      {toasts.map((toast) => {
        const error = toast.tone === "error";
        return (
          <div
            key={toast.id}
            role={error ? "alert" : "status"}
            aria-live={error ? "assertive" : "polite"}
            className="pointer-events-auto flex min-h-[48px] items-center gap-2 rounded-lg bg-orbit-ink py-0.5 pl-4 pr-1 text-[14px] leading-[1.4] text-[#0b1220] shadow-[0_8px_24px_rgba(3,6,13,0.5)]"
          >
            {error ? (
              <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#a01c24] text-[12px] font-bold text-white">
                !
              </span>
            ) : null}
            <span className="min-w-0">{toast.message}</span>
            {toast.action ? (
              <button
                type="button"
                onClick={() => {
                  toast.action?.onClick();
                  onDismiss(toast.id);
                }}
                className="inline-flex min-h-[44px] shrink-0 items-center px-2 font-[650] text-[#1c3f97] hover:underline focus-visible:!outline-[#1c3f97]"
              >
                {toast.action.label}
              </button>
            ) : null}
            <button type="button" onClick={() => onDismiss(toast.id)} aria-label="Dismiss" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-[#3a4660] hover:text-[#0b1220] focus-visible:!outline-[#1c3f97]">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden>
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        );
      })}
    </div>,
    document.body,
  );
}
