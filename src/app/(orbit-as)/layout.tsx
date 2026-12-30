import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ViewAsFrame } from "@/components/orbit/investigator/view-as-frame";
import { investigatorV2On } from "@/lib/orbit/investigator/redesign-on";
import { orbitFontVariables } from "../(orbit)/orbit/fonts";
import "../(orbit)/orbit/orbit.css";

/**
 * The frame for looking at an investigator's pages as they see them. It
 * reads nothing; the page under it decides who may look. The redesigned
 * pages have the person's own frame, which the page draws because only it
 * knows whose they are.
 */
export const metadata: Metadata = { title: "View as an investigator · Prospera" };
export const dynamic = "force-dynamic";

export default function OrbitAsLayout({ children }: { children: ReactNode }) {
  return investigatorV2On() ? children : <ViewAsFrame fontVariables={orbitFontVariables}>{children}</ViewAsFrame>;
}
