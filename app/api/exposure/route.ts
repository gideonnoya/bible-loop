import { connection } from "next/server";
import { currentActor, deviceRequired } from "@/lib/actor";
import { exposureFor } from "@/lib/db";

export async function GET(request: Request) {
  await connection();
  const actor = await currentActor();
  if (!actor) return deviceRequired();
  const url = new URL(request.url);
  const book = url.searchParams.get("book") ?? "";
  const chapter = Number(url.searchParams.get("chapter"));
  const verse = Number(url.searchParams.get("verse"));
  if (!book || !Number.isInteger(chapter) || !Number.isInteger(verse)) {
    return Response.json({ error: "Unknown verse." }, { status: 400 });
  }
  return Response.json(await exposureFor(actor, book, chapter, verse));
}
