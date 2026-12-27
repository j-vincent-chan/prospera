import Link from "next/link";
import { SIGN_OUT_PATH, WAITLIST_PATH, type AccessState } from "@/lib/beta/gate";
import { BetaFrame } from "./beta-frame";
import { arrow, eyebrow, headline, lead, primary, quietLink, small } from "./styles";

/**
 * What the person is told beyond the two sentences everyone sees. Only where
 * there is something they can do about it. The account is signed in with a
 * confirmed address, so this tells nobody anything about someone else.
 */
export function pendingNote(state: AccessState): string | null {
  if (state === "expired") return "Your invitation was not used in time and has expired. Join the waitlist again and we will send a new one.";
  if (state === "unverified") return "Your email address has not been confirmed yet. Open the sign-in link we emailed you, then come back.";
  if (state === "pending") return "Your request is on the waitlist. We will email you when an invitation is ready.";
  return null;
}

/**
 * "Access pending": what a signed-in account without access sees in place of
 * the app. The waitlist, signing out, and signing in as someone else; all
 * three are a link or a plain form post, so they work for an account the
 * gate lets do nothing else.
 */
export function AccessPending({ email, state }: { email: string; state: AccessState }) {
  const more = pendingNote(state);
  return (
    <BetaFrame>
      <div className="mt-11 flex w-full flex-col items-center">
        <p className={eyebrow}>Private beta</p>
        <h1 className={`mt-6 ${headline}`}>Access is currently invite-only.</h1>
        <p className={`mt-4 ${lead}`}>Prospera is available to approved participants during our private beta. Join the waitlist to request access.</p>
        {more ? <p className={`mt-3 ${small} max-w-[400px] [text-wrap:balance]`}>{more}</p> : null}
        <Link href={WAITLIST_PATH} className={`mt-9 max-w-[420px] ${primary}`}>
          <span>Join the waitlist</span>
          <span aria-hidden className={`inline-flex w-[18px] justify-center ${arrow}`}>
            →
          </span>
        </Link>
        <div className={`mt-[22px] flex flex-col items-center gap-2 ${small}`}>
          <p>
            Signed in as <span className="text-orbit-text [overflow-wrap:anywhere]">{email}</span>
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1">
            <form method="post" action={SIGN_OUT_PATH}>
              <input type="hidden" name="next" value={WAITLIST_PATH} />
              <button type="submit" className={`inline-flex min-h-[32px] items-center ${quietLink}`}>
                Sign out
              </button>
            </form>
            <form method="post" action={SIGN_OUT_PATH}>
              <input type="hidden" name="next" value="/login" />
              <button type="submit" className={`group inline-flex min-h-[32px] items-center gap-1 ${quietLink}`}>
                Sign in with another account <span aria-hidden className={arrow}>→</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </BetaFrame>
  );
}
