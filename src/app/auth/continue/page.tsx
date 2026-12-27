import { redirect } from "next/navigation";
import { EntryPage } from "@/components/entry/entry-frame";
import { primary } from "@/components/entry/styles";

/**
 * Interstitial for links sent by email (password reset, invitation, magic
 * link). UCSF mail passes through Proofpoint and Exchange Online, which open
 * links to scan them before anyone clicks; a link that verified on GET was
 * consumed by the scanner. Nothing is verified until the person presses the
 * button, which POSTs to /auth/confirm.
 */
const COPY: Record<string, { eyebrow: string; title: string; body: string; button: string }> = {
  recovery: { eyebrow: "Password reset", title: "Choose a new password for Prospera", body: "Press the button to continue to the password screen. The link works once and expires an hour after it was sent.", button: "Continue to set my password" },
  invite: { eyebrow: "Invitation", title: "Accept your Prospera invitation", body: "Press the button to accept the invitation and choose a password. The link works once.", button: "Accept invitation" },
  magiclink: { eyebrow: "Sign in", title: "Sign in to Prospera", body: "Press the button to finish signing in. The link works once and expires an hour after it was sent.", button: "Sign in" },
  email: { eyebrow: "Confirm email", title: "Confirm your email for Prospera", body: "Press the button to confirm this address.", button: "Confirm" },
};

export default function AuthContinuePage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const tokenHash = typeof searchParams.token_hash === "string" ? searchParams.token_hash : "";
  const type = typeof searchParams.type === "string" ? searchParams.type : "";
  const rawNext = typeof searchParams.next === "string" ? searchParams.next : "";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/review";
  if (!tokenHash || !COPY[type]) redirect("/login?error=expired");
  const copy = COPY[type]!;
  return (
    <EntryPage eyebrow={copy.eyebrow} title={copy.title} lead={copy.body}>
      <form method="post" action="/auth/confirm">
        <input type="hidden" name="token_hash" value={tokenHash} />
        <input type="hidden" name="type" value={type} />
        <input type="hidden" name="next" value={next} />
        <button type="submit" className={primary}>
          {copy.button}
        </button>
        <p className="mt-4 text-[13.5px] leading-normal text-orbit-muted">If this wasn&apos;t you, close this page. Nothing happens until the button is pressed.</p>
      </form>
    </EntryPage>
  );
}
