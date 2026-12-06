import { auth } from "@/lib/auth/server";
import { NextResponse, type NextRequest } from "next/server";

const authProxy = auth.middleware({
  loginUrl: "/auth/sign-in",
});

export function proxy(request: NextRequest) {
  if (request.headers.has("Next-Action")) return NextResponse.next();
  return authProxy(request);
}

export const config = {
  matcher: ["/account", "/account/:path*"],
};
