import type { Metadata } from "next";
import type { ReactNode } from "react";
import { MeShell } from "@/components/orbit/investigator/me-shell";
import { orbitFixtures } from "@/lib/orbit/fixtures/mode";
import { recordOn } from "@/lib/orbit/record/on";
import { orbitFontVariables } from "../(orbit)/orbit/fonts";
import "../(orbit)/orbit/orbit.css";

/**
 * The Investigator view's frame, for an account that is both a strategist
 * and an investigator: the investigators' own, with the switch back and
 * signing out. It reads nothing; the page under it decides who may look.
 */
export const metadata: Metadata = { title: "Investigator view · Prospera" };
export const dynamic = "force-dynamic";

export default function OrbitMeLayout({ children }: { children: ReactNode }) {
  return (
    <MeShell fontVariables={orbitFontVariables} fixtures={orbitFixtures()} record={recordOn()}>
      {children}
    </MeShell>
  );
}
