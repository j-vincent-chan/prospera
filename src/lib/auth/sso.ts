/**
 * Whether the "Sign in with UCSF MyAccess" button on the sign-in page can be
 * pressed.
 *
 * Single sign-on is not connected to Prospera yet, so the button is shown
 * greyed out and the page leads with email and password. When MyAccess is
 * set up in the sign-in service, set NEXT_PUBLIC_SSO_ENABLED=true and
 * redeploy: the button works again and the page goes back to leading with it.
 *
 * The name starts with NEXT_PUBLIC_ because the sign-in page runs in the
 * browser; the value says nothing a visitor cannot already see on the page.
 */
const ON = new Set(["true", "1", "on", "yes"]);

/** Off unless the variable says so in as many words. */
export function ssoEnabled(raw: string | undefined = process.env.NEXT_PUBLIC_SSO_ENABLED): boolean {
  return ON.has((raw ?? "").trim().toLowerCase());
}
