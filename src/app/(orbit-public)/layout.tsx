import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../(orbit)/orbit/orbit.css";

/**
 * The pages an investigator opens from a personal link, with no Prospera
 * account (plan PR 8). Orbit's look, and nothing of the strategist's shell.
 * The frame is chosen where the token is known (`i/[token]/layout.tsx`).
 *
 * It reads nothing. Each page under it decides what a token may see.
 * No third-party script is loaded here or anywhere above it.
 */
export const metadata: Metadata = { title: "Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default function OrbitPublicLayout({ children }: { children: ReactNode }) {
  return children;
}
