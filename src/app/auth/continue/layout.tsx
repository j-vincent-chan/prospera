import type { ReactNode } from "react";
import { EntryFrame, EntryMain } from "@/components/entry/entry-frame";
import "../../(orbit)/orbit/orbit.css";

/**
 * The frame for the page a link in an email opens (an invitation, a password
 * reset, a one-time sign-in): the dark one the sign-in page uses. Nobody is
 * signed in yet, so there is nothing beside the logo. The page used to sit
 * in the light public frame (`app/(public)`); the address is the same.
 */
export default function AuthContinueLayout({ children }: { children: ReactNode }) {
  return (
    <EntryFrame>
      <EntryMain>{children}</EntryMain>
    </EntryFrame>
  );
}
