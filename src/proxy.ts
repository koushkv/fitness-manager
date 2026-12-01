import { NextResponse, type NextRequest } from "next/server";

// /api/sync/* authenticates with a personal bearer token instead of the session cookie.
const PUBLIC_PATHS = ["/login", "/register", "/setup", "/api/health", "/api/sync"];

/**
 * Optimistic auth gate: redirects to /login when no session cookie is present.
 * Real session validation happens server-side in every page/action/route (see lib/auth/dal.ts).
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (request.cookies.has("fm_session")) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname !== "/" ? `?next=${encodeURIComponent(pathname + search)}` : "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|robots.txt|.*\\.(?:png|jpg|svg|ico|webmanifest)$).*)"],
};
