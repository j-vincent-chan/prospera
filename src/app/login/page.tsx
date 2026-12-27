"use client";

import { useEffect, useId, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { LoginMark } from "./login-mark";

const SSO_DOMAIN = process.env.NEXT_PUBLIC_SSO_DOMAIN?.trim() || "ucsf.edu";

function safeNext(): string {
  if (typeof window === "undefined") return "/review";
  const next = new URLSearchParams(window.location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/review";
}

/** Orbit's control styles (`components/orbit/opportunity/styles.ts`), at the size a sign-in form wants. */
const field = "min-h-[46px] w-full rounded-[7px] border border-orbit-line bg-orbit-ground px-3 py-2 text-[16px] leading-[1.45] text-orbit-ink placeholder:text-orbit-muted/70";
const label = "text-[13px] font-semibold text-orbit-text";
const primary = "inline-flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-[7px] bg-orbit-act px-[17px] py-2 text-center text-[15px] font-semibold leading-[1.3] text-orbit-act-ink hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45";
const secondary = "inline-flex min-h-[46px] w-full items-center justify-center rounded-[7px] border border-orbit-line px-[17px] py-2 text-center text-[15px] font-semibold leading-[1.3] text-orbit-ink hover:bg-orbit-raised disabled:cursor-not-allowed disabled:opacity-45";

export default function LoginPage() {
  const emailId = useId();
  const passwordId = useId();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<"sso" | "password" | "reset" | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const flag = params.get("error");
    if (flag !== "auth" && flag !== "expired") return;
    // Supabase reports why a link failed in the URL fragment, which survives the
    // redirect through /auth/callback. Without it every failure reads "expired".
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const code = hash.get("error_code");
    if (code === "otp_expired") {
      setError("That link has already been used or has expired. Links work once and last an hour — choose Forgot password to get a new one.");
    } else if (code === "access_denied") {
      setError("That link was refused. Request a new one with Forgot password, or sign in with your password below.");
    } else if (flag === "expired" && params.get("type") === "recovery") {
      setError("That password-reset link has already been used or has expired. Choose Forgot password to get a new one.");
    } else if (flag === "expired") {
      setError("That sign-in link has expired. Open your invitation again to request a new one, or sign in with your password.");
    } else {
      setError("That link didn't work. It may already have been used — choose Forgot password to get a new one.");
    }
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);

  async function signInWithSso() {
    setError(null);
    setNotice(null);
    setBusy("sso");
    const supabase = createClient();
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext())}`;
    const { data, error: ssoErr } = await supabase.auth.signInWithSSO({
      domain: SSO_DOMAIN,
      options: { redirectTo },
    });
    if (ssoErr || !data?.url) {
      setBusy(null);
      setError(
        /provider|sso|domain/i.test(ssoErr?.message ?? "")
          ? "UCSF MyAccess isn't connected to Prospera yet. Sign in with your password below, or ask a team owner."
          : (ssoErr?.message ?? "Could not start single sign-on."),
      );
      return;
    }
    window.location.assign(data.url);
  }

  async function signInWithPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy("password");
    const supabase = createClient();
    const { error: signErr } = await supabase.auth.signInWithPassword({ email, password });
    if (signErr) {
      setBusy(null);
      setError(signErr.message);
      return;
    }
    // A full page load, not a move inside the app: the server answers with the page the person lands on (Orbit, for a
    // team whose default it is), and the browser keeps this screen up until that page is ready. Moving inside the app
    // drew the classic frame, or nothing at all, on the way. The button stays on "Signing in…" until this page is gone.
    window.location.assign(safeNext());
  }

  async function forgotPassword() {
    setError(null);
    setNotice(null);
    if (!email.trim()) {
      setError("Enter your email address first, then choose Forgot password.");
      return;
    }
    setBusy("reset");
    const supabase = createClient();
    const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/settings?password=reset")}`,
    });
    setBusy(null);
    if (resetErr) {
      setError(resetErr.message);
      return;
    }
    setNotice(`If ${email.trim()} is a Prospera account, a reset link is on its way. It works once and expires in an hour.`);
  }

  return (
    // The page's side padding is on the outside and the 1380px limit inside it, as in Orbit's header and shell, so on a
    // screen wider than that the words, the form and the drawing stay in line with the logo above and the foot below.
    <main className="relative flex flex-1 overflow-clip px-orbit-pad">
      <div className="relative mx-auto grid w-full max-w-[1380px] content-center items-center gap-x-[clamp(32px,6vw,96px)] gap-y-9 py-[clamp(20px,5vh,72px)] [--ring:clamp(400px,min(38.5vw,62vh),550px)] min-[1000px]:min-h-[calc(var(--ring)*1.18)] min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(0,410px)]">
        {/*
          The logo's first letter, large, in particles, behind the words. `--ring` is the ring's width; the box is that
          divided by 0.69 (`MARK_RADIUS`), so there is room for the dust around it. It is placed so the stem falls on the
          content's left edge, under the stem of the logo in the header, with the ring's centre on this row's middle. The
          ring follows the window's height as well as its width, so it is whole on a short laptop screen, and the
          words inside it are sized from it, so they always fit.
        */}
        <LoginMark className="absolute left-[calc(var(--ring)*-0.2246)] top-1/2 w-[calc(var(--ring)/0.69)] -translate-y-1/2 max-[999px]:hidden" />

        <section className="relative max-[999px]:mx-auto max-[999px]:w-full max-[999px]:max-w-[460px] min-[1000px]:max-w-[var(--ring)] min-[1000px]:pl-[calc(var(--ring)*0.152)]">
          <p className="font-orbit-mono text-orbit-label font-medium uppercase text-orbit-blue">UCSF research development</p>
          <h1 className="mt-3 font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink min-[1000px]:text-[length:calc(var(--ring)*0.1)]">Sign in to Prospera</h1>
          <p className="mt-4 max-w-[30ch] text-orbit-lead text-orbit-text min-[1000px]:text-[length:calc(var(--ring)*0.04)]">Funding opportunities, and the investigators they fit.</p>
        </section>

        <form onSubmit={signInWithPassword} className="relative flex w-full flex-col gap-4 rounded-[14px] border border-orbit-rule bg-orbit-panel p-[clamp(20px,2.4vw,30px)] max-[999px]:mx-auto max-[999px]:max-w-[460px]">
          <button type="button" onClick={signInWithSso} disabled={busy !== null} className={primary}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="3" y="11" width="18" height="11" rx="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
            {busy === "sso" ? "Opening UCSF MyAccess…" : "Sign in with UCSF MyAccess"}
          </button>
          <p className="-mt-1 text-center text-[13px] text-orbit-muted">Single sign-on for UCSF faculty and staff</p>

          <div className="my-1 flex items-center gap-3 font-orbit-mono text-[10.5px] font-medium uppercase tracking-[0.07em] text-orbit-muted">
            <span className="h-px flex-1 bg-orbit-rule" />
            External collaborators
            <span className="h-px flex-1 bg-orbit-rule" />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={emailId} className={label}>
              Email
            </label>
            <input id={emailId} type="email" autoComplete="email" placeholder="you@ucsf.edu" value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor={passwordId} className={label}>
                Password
              </label>
              <button type="button" onClick={forgotPassword} disabled={busy !== null} className="text-[13px] font-[580] text-orbit-blue hover:underline hover:underline-offset-4 disabled:cursor-not-allowed disabled:opacity-45">
                {busy === "reset" ? "Sending…" : "Forgot password?"}
              </button>
            </div>
            <input id={passwordId} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={field} />
          </div>

          {error ? (
            <p role="alert" className="text-[14px] leading-normal text-orbit-red">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p role="status" className="text-[14px] leading-normal text-orbit-mint">
              {notice}
            </p>
          ) : null}

          <button type="submit" disabled={busy !== null || !email || !password} className={secondary}>
            {busy === "password" ? "Signing in…" : "Sign in with password"}
          </button>
        </form>
      </div>
    </main>
  );
}
