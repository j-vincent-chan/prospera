import type { ReactNode } from "react";
import { EntryFrame } from "@/components/entry/entry-frame";
import "../(orbit)/orbit/orbit.css";

/**
 * The frame for signing in: the dark one the invitation and set-password
 * pages share (`EntryFrame`), with nothing beside the logo.
 *
 * It reads nothing and decides nothing: who may pass is the middleware's and
 * the sign-in form's business.
 */
export default function LoginLayout({ children }: { children: ReactNode }) {
  return <EntryFrame>{children}</EntryFrame>;
}
