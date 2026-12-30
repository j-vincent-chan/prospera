import type { Metadata } from "next";
import type { ReactNode } from "react";
import { LinkFrame } from "@/components/orbit/investigator/link-frame";
import { linksV2On } from "@/lib/orbit/investigator/redesign-on";
import { orbitFontVariables } from "../(orbit)/orbit/fonts";
import "../(orbit)/orbit/orbit.css";

/**
 * The frame for pages an investigator opens from a personal link, with no
 * Prospera account (plan PR 8). Orbit's look, and nothing of the strategist's
 * shell: no navigation into the app, no sign-in, no team name, no search.
 *
 * It reads nothing. Each page under it decides what a token may see.
 * No third-party script is loaded here or anywhere above it.
 */
export const metadata: Metadata = { title: "Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default function OrbitPublicLayout({ children }: { children: ReactNode }) {
  // The redesigned pages have a frame of their own, chosen where the token is known (`i/[token]/layout.tsx`).
  if (linksV2On()) return children;
  return <LinkFrame fontVariables={orbitFontVariables}>{children}</LinkFrame>;
}
