import { auth } from "@/lib/auth/server";
import { DEVICE_COOKIE, DEVICE_HEADER, DEVICE_MAX_AGE, readSignedDeviceId, signDeviceId } from "@/lib/device";
import { NextResponse, type NextRequest } from "next/server";

const authProxy = auth.middleware({
  loginUrl: "/auth/sign-in",
});

function deviceToken(request: NextRequest) {
  const current = request.cookies.get(DEVICE_COOKIE)?.value;
  if (readSignedDeviceId(current)) return current as string;
  return signDeviceId(crypto.randomUUID());
}

export async function proxy(request: NextRequest) {
  const token = deviceToken(request);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(DEVICE_HEADER, token);
  const path = request.nextUrl.pathname;
  const account = path === "/account" || path.startsWith("/account/");
  const response =
    account && !request.headers.has("Next-Action")
      ? await authProxy(request)
      : NextResponse.next({ request: { headers: requestHeaders } });
  response.cookies.set(DEVICE_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: DEVICE_MAX_AGE,
  });
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
