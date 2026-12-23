"use client";

import { createContext, useContext, type ReactNode } from "react";

/** The attribute Orbit's stylesheet and Tailwind colors are scoped to. */
export const ORBIT_INTERFACE = "orbit";

/**
 * What something needs in order to look like Orbit when it renders outside
 * Orbit's wrapper. A panel or a toast is portalled into `document.body`, where
 * neither the wrapper's `data-interface` attribute nor its font variables
 * reach. `useOrbitSurface()` gives a portal root both.
 */
type Surface = { "data-interface": string; className: string };

const SurfaceContext = createContext<Surface | null>(null);

export function OrbitSurfaceProvider({ fontVariables, children }: { /** The class names from `app/(orbit)/orbit/fonts.ts`. */ fontVariables: string; children: ReactNode }) {
  return <SurfaceContext.Provider value={{ "data-interface": ORBIT_INTERFACE, className: fontVariables }}>{children}</SurfaceContext.Provider>;
}

/** Props to spread on a portal's root element. Throws outside the Orbit layout, where an Orbit panel would render unstyled. */
export function useOrbitSurface(): Surface {
  const surface = useContext(SurfaceContext);
  if (!surface) throw new Error("Orbit's panel and toast must render inside the Orbit layout.");
  return surface;
}
