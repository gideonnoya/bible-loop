import { connection } from "next/server";
import { statsFor } from "@/lib/db";
import { anonRequired, readAnonId } from "@/lib/http";

export async function GET(request: Request) {
  await connection();
  const anonId = readAnonId(request);
  if (!anonId) return anonRequired();
  return Response.json(await statsFor(anonId));
}
