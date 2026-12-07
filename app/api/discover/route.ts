import { connection } from "next/server";
import { currentActor, deviceRequired } from "@/lib/actor";
import { discover } from "@/lib/db";

export async function GET() {
  await connection();
  const actor = await currentActor();
  if (!actor) return deviceRequired();
  const loops = await discover(actor, 5);
  return Response.json({ loops });
}
