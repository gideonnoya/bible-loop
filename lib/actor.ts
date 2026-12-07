import { cookies, headers } from "next/headers";
import { auth } from "@/lib/auth/server";
import { DEVICE_COOKIE, DEVICE_HEADER, isUuid, readSignedDeviceId, type Actor } from "@/lib/device";

export type { Actor };

export function deviceRequired() {
  return Response.json({ error: "Missing device." }, { status: 400 });
}

export async function currentActor(): Promise<Actor | null> {
  const headerList = await headers();
  const jar = await cookies();
  const token = headerList.get(DEVICE_HEADER) ?? jar.get(DEVICE_COOKIE)?.value;
  const anonId = readSignedDeviceId(token);
  if (!anonId) return null;
  const session = await auth.getSession();
  const id = session.data?.user?.id;
  const userId = typeof id === "string" && isUuid(id) ? id.toLowerCase() : null;
  return { userId, anonId };
}
