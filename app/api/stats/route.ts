import { connection } from "next/server";
import { currentActor, deviceRequired } from "@/lib/actor";
import { statsFor } from "@/lib/db";

export async function GET() {
  await connection();
  const actor = await currentActor();
  if (!actor) return deviceRequired();
  return Response.json(await statsFor(actor));
}
