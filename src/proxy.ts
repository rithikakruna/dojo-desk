import { NextResponse, type NextRequest } from "next/server";

// Fast redirect for signed-out visitors. The real role check happens on the server for every page and action.
export function proxy(req: NextRequest) {
  if (req.cookies.has("dd_s")) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = {
  matcher: ["/((?!login|api|_next|favicon.ico|manifest.webmanifest|icon).*)"],
};
