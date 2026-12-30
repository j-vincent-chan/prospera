import type { ReactNode } from "react";
import { OrbitLogo } from "@/components/orbit/orbit-shell";
import { ORBIT_INTERFACE, OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { cn } from "@/lib/utils/cn";

/** The plain frame of a link that opens nothing: the wordmark and the page. */
export function LinkFrame({ fontVariables, children }: { fontVariables: string; children: ReactNode }) {
  return (
    <div data-interface={ORBIT_INTERFACE} className={cn(fontVariables, "flex min-h-screen flex-col bg-orbit-ground")}>
      <OrbitSurfaceProvider fontVariables={fontVariables}>
        <OrbitToastProvider>
          <header className="border-b border-orbit-rule px-orbit-pad">
            <div className="mx-auto flex min-h-[clamp(58px,5.4vw,76px)] max-w-[1380px] items-center">
              <OrbitLogo />
              <span className="sr-only">Prospera</span>
            </div>
          </header>
          <main id="orbit-main" className="mx-auto w-full max-w-[1380px] flex-1 px-orbit-pad pb-16 pt-[clamp(20px,3vw,36px)]">
            {children}
          </main>
        </OrbitToastProvider>
      </OrbitSurfaceProvider>
    </div>
  );
}
