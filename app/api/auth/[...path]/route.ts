import { allowSiteOrigin } from "@/lib/auth/trusted-origin";
import { auth } from "@/lib/auth/server";
import { connection } from "next/server";

const routes = auth.handler();

async function trusted(request: Request, context: { params: Promise<{ path: string[] }> }) {
  await connection();
  await allowSiteOrigin({
    origin: request.headers.get("origin"),
    host: request.headers.get("host"),
    forwardedHost: request.headers.get("x-forwarded-host"),
  });
  const method = request.method;
  if (method === "PUT") return routes.PUT(request, context);
  if (method === "PATCH") return routes.PATCH(request, context);
  if (method === "DELETE") return routes.DELETE(request, context);
  return routes.POST(request, context);
}

export const GET = routes.GET;
export const POST = trusted;
export const PUT = trusted;
export const PATCH = trusted;
export const DELETE = trusted;
