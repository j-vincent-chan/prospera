import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../(orbit)/orbit/orbit.css";

/**
 * Looking at an investigator's pages as they see them. The page draws the
 * frame, because only it knows whose pages they are and who may look.
 */
export const metadata: Metadata = { title: "View as an investigator · Prospera" };
export const dynamic = "force-dynamic";

export default function OrbitAsLayout({ children }: { children: ReactNode }) {
  return children;
}
