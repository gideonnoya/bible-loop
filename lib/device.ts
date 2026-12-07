import { createHmac, timingSafeEqual } from "node:crypto";

export const DEVICE_COOKIE = "bible-loop-device";
export const DEVICE_HEADER = "x-bible-loop-device";
export const DEVICE_MAX_AGE = 60 * 60 * 24 * 400;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type Actor = {
  userId: string | null;
  anonId: string;
};

export function isUuid(value: string | null | undefined): value is string {
  return Boolean(value && UUID.test(value));
}

function cookieSecret() {
  const secret = process.env.NEON_AUTH_COOKIE_SECRET;
  if (!secret) throw new Error("Missing NEON_AUTH_COOKIE_SECRET");
  return secret;
}

export function signDeviceId(id: string) {
  if (!isUuid(id)) throw new Error("Missing device.");
  const mac = createHmac("sha256", cookieSecret()).update(id.toLowerCase()).digest("base64url");
  return `${id.toLowerCase()}.${mac}`;
}

export function readSignedDeviceId(token: string | null | undefined) {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const id = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  if (!isUuid(id)) return null;
  const expected = createHmac("sha256", cookieSecret()).update(id.toLowerCase()).digest("base64url");
  const actual = Buffer.from(mac);
  const wanted = Buffer.from(expected);
  if (actual.length !== wanted.length || !timingSafeEqual(actual, wanted)) return null;
  return id.toLowerCase();
}
