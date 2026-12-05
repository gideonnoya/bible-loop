import { connection } from "next/server";
import { discover } from "@/lib/db";

export async function GET() {
  await connection();
  const loops = await discover(5);
  return Response.json({ loops });
}
