import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath } from "@/lib/auth/public-paths";
import { ACCESS_PENDING_PATH, FORBIDDEN_MESSAGE, mustHaveAccess, posts, refusal, toAccessState, waitsForPassword } from "@/lib/beta/gate";
import { inviteOnlyMode } from "@/lib/beta/mode";
import { CLASSIC_COOKIE, CLASSIC_COOKIE_MAX_AGE, CLASSIC_PARAM, SEARCH_HEADER, classicChoice } from "@/lib/orbit/cut-over";
import { skipsSessionForFixtures } from "@/lib/orbit/fixtures/mode";

export async function updateSession(request: NextRequest) {
  // The (app) layout reads x-pathname to gate users who have no team yet;
  // it has to travel on the request headers to reach server components.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", request.nextUrl.pathname);
  // The query travels the same way, so the layout can tell a plain classic address from one that carries a filter
  // (`lib/orbit/cut-over-server.ts`). Always set here, so a browser cannot send its own.
  requestHeaders.set(SEARCH_HEADER, request.nextUrl.search);
  let supabaseResponse = NextResponse.next({
    request: { headers: requestHeaders },
  });

  // Orbit's fixtures mode shows invented people with no database, so an Orbit
  // address needs no session there. Refused in production and on Vercel
  // (`lib/orbit/fixtures/mode.ts`), where this is false for every path.
  if (skipsSessionForFixtures(request.nextUrl.pathname, { ORBIT_FIXTURES: process.env.ORBIT_FIXTURES, NODE_ENV: process.env.NODE_ENV, VERCEL: process.env.VERCEL })) {
    return supabaseResponse;
  }

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          // request.cookies.set rewrites the request's cookie header; carry it forward.
          const cookieHeader = request.headers.get("cookie");
          if (cookieHeader) requestHeaders.set("cookie", cookieHeader);
          supabaseResponse = NextResponse.next({
            request: { headers: requestHeaders },
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const inviteOnly = inviteOnlyMode();
  const isPublic = isPublicPath(path, { inviteOnly });

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    // Come back to invitation / join links after signing in.
    if (path !== "/" && path !== "/login") url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }

  // The private beta (`lib/beta/gate.ts`): a signed-in account needs access for everything but the waitlist, the
  // "access pending" page and signing in or out. The database answers for the caller, from the account's own session,
  // on every request, so access that is taken away stops working at once, in a session that is already open too. With
  // INVITE_ONLY_MODE off this is skipped and no request pays for it.
  // Any POST could run a server action, whether or not it says so, so every POST counts as one.
  const serverAction = posts(request.method, request.headers.has("next-action"));
  if (mustHaveAccess({ inviteOnly, signedIn: Boolean(user), path, serverAction })) {
    const { data, error } = await supabase.rpc("beta_access_check");
    // Anything but a clear "granted" is refused, a failed check included.
    if (error || toAccessState(data) !== "granted") {
      const refused =
        refusal({ path, serverAction }) === "forbid"
          ? NextResponse.json({ error: FORBIDDEN_MESSAGE }, { status: 403 })
          : NextResponse.redirect(Object.assign(request.nextUrl.clone(), { pathname: ACCESS_PENDING_PATH, search: "" }));
      // Keep a session the auth server refreshed during this request.
      supabaseResponse.cookies.getAll().forEach((cookie) => refused.cookies.set(cookie));
      refused.headers.set("Cache-Control", "private, no-store");
      return refused;
    }
  }

  // Accounts created from an invitation must set a password before anything else.
  // While invite-only, the pages that tell someone without access where they stand are left alone: an account that
  // may not come in is not asked to choose a password for it. (Past the gate above, everyone here has access.)
  if (user && user.user_metadata?.password_pending && !path.startsWith("/set-password") && !path.startsWith("/auth") && !path.startsWith("/api/") && !(inviteOnly && waitsForPassword(path))) {
    const url = request.nextUrl.clone();
    url.pathname = "/set-password";
    url.search = "";
    if (path !== "/" && path !== "/login") url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }

  if (user && path === "/login") {
    const url = request.nextUrl.clone();
    const next = request.nextUrl.searchParams.get("next");
    url.pathname = next && next.startsWith("/") && !next.startsWith("//") ? next : "/review";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // The cut-over (`lib/orbit/cut-over.ts`): remember "use the classic screens" when a classic address asks for it, and
  // forget it when the person opens Orbit again. A request that does neither, which is every request from a team that
  // never made Orbit its default, leaves here untouched.
  const choice = classicChoice({
    path,
    param: request.nextUrl.searchParams.get(CLASSIC_PARAM),
    hasCookie: request.cookies.has(CLASSIC_COOKIE),
    prefetch: request.headers.get("next-router-prefetch") === "1" || /prefetch/i.test(request.headers.get("purpose") ?? request.headers.get("sec-purpose") ?? ""),
  });
  if (choice === "stay") supabaseResponse.cookies.set(CLASSIC_COOKIE, "1", { path: "/", maxAge: CLASSIC_COOKIE_MAX_AGE, sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" });
  if (choice === "leave") supabaseResponse.cookies.set(CLASSIC_COOKIE, "", { path: "/", maxAge: 0 });

  return supabaseResponse;
}
