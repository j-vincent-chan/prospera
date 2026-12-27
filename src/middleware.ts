import { NextResponse, type NextRequest } from "next/server";
import { isStaticAssetRequest } from "@/lib/beta/gate";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  // The files in `public/` and the app's icons need no session. Nothing else is let past unseen.
  if (isStaticAssetRequest(request.method, request.nextUrl.pathname)) return NextResponse.next();
  return updateSession(request);
}

export const config = {
  // Everything but Next's own static files. This used to leave out any address ending in an image extension, which
  // also left out pages of the app (`/opportunities/x.png` is one), and a POST to a page can run a server action.
  // Images are now let through above, by method and by where they live, and nothing else is.
  matcher: ["/((?!_next/static|_next/image).*)"],
};
