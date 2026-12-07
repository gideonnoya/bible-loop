import { neon } from "@neondatabase/serverless";
import { headers } from "next/headers";

export type OriginHeaders = {
  origin: string | null;
  host: string | null;
  forwardedHost: string | null;
};

function firstHost(value: string | null) {
  const host = value?.split(",")[0]?.trim().toLowerCase() ?? "";
  return host;
}

function isLocalHost(host: string) {
  return (
    host === "localhost" ||
    host.startsWith("localhost:") ||
    host === "127.0.0.1" ||
    host.startsWith("127.0.0.1:") ||
    host === "[::1]" ||
    host.startsWith("[::1]:")
  );
}

/**
 * Origin Neon Auth should trust for this request.
 * Returns null for localhost (already allowed) and for any origin whose host
 * is not the host that served the request.
 */
export function originToTrust(input: OriginHeaders): string | null {
  const header = input.origin?.trim() ?? "";
  if (!header || header === "null") return null;
  let url: URL;
  try {
    url = new URL(header);
  } catch {
    return null;
  }
  if (url.origin !== header || url.username || url.password) return null;
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const siteHost = firstHost(input.forwardedHost) || firstHost(input.host);
  if (!siteHost || url.host.toLowerCase() !== siteHost) return null;
  if (isLocalHost(siteHost)) return null;
  if (url.protocol !== "https:") return null;
  if (url.origin.length > 200) return null;
  return url.origin;
}

async function headerSource(): Promise<OriginHeaders> {
  const headerStore = await headers();
  return {
    origin: headerStore.get("origin"),
    host: headerStore.get("host"),
    forwardedHost: headerStore.get("x-forwarded-host"),
  };
}

async function storeOrigin(origin: string) {
  const url = process.env.DATABASE_URL;
  if (!url) return;
  const sql = neon(url);
  await sql`
    UPDATE neon_auth.project_config
    SET trusted_origins = trusted_origins || jsonb_build_array(${origin}::text)
    WHERE NOT (trusted_origins @> jsonb_build_array(${origin}::text))
  `;
}

/** Remember this request's site origin so Neon Auth accepts sign-in and sign-up. */
export async function allowSiteOrigin(source?: OriginHeaders) {
  const origin = originToTrust(source ?? (await headerSource()));
  if (!origin) return null;
  try {
    await storeOrigin(origin);
  } catch {
    return null;
  }
  return origin;
}
