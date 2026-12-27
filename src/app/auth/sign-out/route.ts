import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { sameOrigin } from "@/lib/beta/public-request";

/**
 * Signing out, as a plain form post.
 *
 * The pages on the way in used a server action for this. While Prospera is
 * invite-only an account without access may run no server action at all
 * (`lib/beta/gate.ts`), and it must still be able to sign out, so those pages
 * post here instead. `next` is where to land afterwards, on this site only.
 *
 * Only a form on this site may post here: another site cannot sign a person
 * out by sending them a link.
 */
export async function POST(request: Request) {
  const { origin } = new URL(request.url);
  const form = await request.formData().catch(() => null);
  const raw = form?.get("next");
  const next = typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/login";

  if (sameOrigin(request.headers.get("origin"), request.headers.get("x-forwarded-host") ?? request.headers.get("host"))) {
    const cookieStore = cookies();
    const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            /* ignore */
          }
        },
      },
    });
    await supabase.auth.signOut();
  }
  return NextResponse.redirect(`${origin}${next}`, 303);
}
