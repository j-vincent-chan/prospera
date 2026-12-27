import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath } from "@/lib/auth/public-paths";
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
  const isPublic = isPublicPath(path);

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    // Come back to invitation / join links after signing in.
    if (path !== "/" && path !== "/login") url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }

  // Accounts created from an invitation must set a password before anything else.
  if (user && user.user_metadata?.password_pending && !path.startsWith("/set-password") && !path.startsWith("/auth") && !path.startsWith("/api/")) {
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
