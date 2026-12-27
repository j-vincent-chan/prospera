import { AccountLine } from "./account-line";
import { BetaFrame } from "./beta-frame";
import { EmailPanel } from "./email-panel";
import { eyebrow, headline, lead } from "./styles";

/**
 * The waitlist: what `/` shows while Prospera is invite-only. One purpose,
 * one field, one button, and a small way in underneath for someone who
 * already has access.
 */
export function WaitlistLanding({ signedInAs }: { signedInAs?: string | null }) {
  return (
    <BetaFrame>
      <EmailPanel
        endpoint="/api/waitlist"
        fieldLabel="Institutional email"
        placeholder="Enter your institutional email"
        submitLabel="Join the waitlist"
        defaultEmail={signedInAs ?? ""}
        intro={
          <>
            <p className={eyebrow}>Private beta</p>
            <h1 className={`mt-6 ${headline}`}>Welcome to Prospera.</h1>
            <p className={`mt-4 ${lead}`}>
              Prospera is currently invite-only.
              <br />
              Join the waitlist to request access.
            </p>
          </>
        }
        doneTitle="You&rsquo;re on the list."
        doneBody={
          <>
            Thank you for your interest in Prospera.
            <br />
            We&rsquo;ll be in touch when an invitation becomes available.
          </>
        }
      />
      <AccountLine signedInAs={signedInAs} />
    </BetaFrame>
  );
}
