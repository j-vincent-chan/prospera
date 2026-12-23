"use client";

import { useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useOrbitSurface } from "@/components/orbit/orbit-surface";
import { useHydrated } from "@/components/ui/use-hydrated";
import { useModal } from "@/components/ui/use-modal";
import { cn } from "@/lib/utils/cn";

/**
 * Orbit's panel: a block over the page for one thing at a time (the evidence
 * behind a match, a message before it is sent). Same modal contract as the
 * classic `SlideOver` and `Dialog`, from the same hook: Esc and the backdrop
 * close it, Tab stays inside, focus returns to what opened it.
 *
 * It is Orbit's own because it renders into `document.body`, outside Orbit's
 * wrapper, so the classic panels would come out in the classic look. The
 * portal's root carries Orbit's attribute and font variables
 * (`useOrbitSurface`), which is all the scoped stylesheet needs.
 *
 * On a wide screen it sits at the right edge with the page visible beside it;
 * at 900px and below it is centered and takes the width.
 */
export function OrbitPanel({
  open,
  onClose,
  label,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** Accessible name for the panel. */
  label: string;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const surface = useOrbitSurface();
  // A portal cannot be in server HTML: wait for hydration when open on the first render (see `SlideOver`).
  const hydrated = useHydrated();
  const active = open && hydrated;
  useModal(panelRef, active, onClose);

  if (!active || typeof document === "undefined") return null;

  return createPortal(
    <div data-interface={surface["data-interface"]} className={cn(surface.className, "fixed inset-0 z-50 flex items-center justify-center p-2.5 min-[901px]:justify-end min-[901px]:pr-3.5")}>
      <div onClick={onClose} className="absolute inset-0 bg-[#03060d]/80" aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className="relative flex max-h-[92vh] w-[min(720px,calc(100vw-20px))] flex-col overflow-y-auto rounded-xl border border-orbit-line bg-orbit-panel text-orbit-ink shadow-[0_24px_64px_rgba(3,6,13,0.6)] outline-none"
      >
        <div className="flex flex-col gap-4 px-[clamp(16px,3vw,28px)] pb-[26px] pt-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
