import Link from "next/link";
import { SIGN_OUT_PATH } from "@/lib/beta/gate";
import { arrow, quietLink, small } from "./styles";

/**
 * The small line under the button, the same in every state of the page:
 * the way in for someone who already has access, or, for someone who is
 * signed in without it, who they are signed in as and a way to change that.
 *
 * Signing out is a plain form post to `/auth/sign-out`, not a server action,
 * so it works for an account the gate lets do nothing else.
 */
/** A taller area to tap, without moving anything: the padding is cancelled by an equal negative margin. */
const TOUCH = "-my-[7px] inline-block py-[7px]";

export function AccountLine({ signedInAs, question = "Already have access?" }: { signedInAs?: string | null; question?: string }) {
  if (signedInAs) {
    return (
      <form method="post" action={SIGN_OUT_PATH} className={`mt-[22px] ${small}`}>
        <input type="hidden" name="next" value="/login" />
        Signed in as <span className="text-orbit-text [overflow-wrap:anywhere]">{signedInAs}</span>.{" "}
        <button type="submit" className={`group ${TOUCH} ${quietLink}`}>
          Use another account <span aria-hidden className={arrow}>→</span>
        </button>
      </form>
    );
  }
  return (
    <p className={`mt-[22px] ${small}`}>
      {question}{" "}
      <Link href="/login" className={`group ${TOUCH} ${quietLink}`}>
        Sign in <span aria-hidden className={arrow}>→</span>
      </Link>
    </p>
  );
}
